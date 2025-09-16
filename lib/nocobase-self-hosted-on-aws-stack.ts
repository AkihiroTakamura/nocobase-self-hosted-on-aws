import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as rds from 'aws-cdk-lib/aws-rds';
import * as ecs_patterns from 'aws-cdk-lib/aws-ecs-patterns';
import type { Construct } from 'constructs';

export class NocobaseSelfHostedOnAwsStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    const vpc = new ec2.Vpc(this, 'VPC', {
      maxAzs: 2,
      subnetConfiguration: [
        {
          cidrMask: 24,
          name: 'Public',
          subnetType: ec2.SubnetType.PUBLIC,
        },
        {
          cidrMask: 24,
          name: 'Private',
          subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS,
        }
      ],
      natGateways: 1,
      natGatewayProvider: ec2.NatProvider.instanceV2({
        instanceType: new ec2.InstanceType('t4g.nano'),
        machineImage: ec2.MachineImage.latestAmazonLinux2023({
          edition: ec2.AmazonLinuxEdition.STANDARD,
          cpuType: ec2.AmazonLinuxCpuType.ARM_64,
        }),
      }),

    });

    const dbInstance = new rds.DatabaseInstance(this, 'RdsPostgres', {
      engine: rds.DatabaseInstanceEngine.postgres({ version: rds.PostgresEngineVersion.VER_15 }),
      vpc,
      instanceType: ec2.InstanceType.of(ec2.InstanceClass.BURSTABLE3, ec2.InstanceSize.MICRO),
      multiAz: false,
      publiclyAccessible: false,
      allocatedStorage: 20,
      maxAllocatedStorage: 100,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      deletionProtection: false,
      databaseName: 'nocobase',
      credentials: rds.Credentials.fromGeneratedSecret('postgres'),
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
    });

    const cluster = new ecs.Cluster(this, 'EcsCluster', { vpc });

    const fargateService = new ecs_patterns.ApplicationLoadBalancedFargateService(this, 'EcsService', {
      cluster,
      cpu: 1024,
      desiredCount: 1,
      memoryLimitMiB: 2048,
      taskImageOptions: {
        image: ecs.ContainerImage.fromRegistry('nocobase/nocobase:latest'),
        environment: {
          APP_ENV: 'production',
          APP_KEY: 'your_app_key_here', // Change this to a secure key
          DB_DIALECT: 'postgres',
          DB_HOST: dbInstance.dbInstanceEndpointAddress,
          DB_PORT: '5432',
          DB_DATABASE: 'nocobase',
          DB_USER: 'postgres',
          DB_DIALECT_OPTIONS_SSL_REJECT_UNAUTHORIZED: 'false',
        },
        secrets: {
          // biome-ignore lint/style/noNonNullAssertion: <explanation>
          DB_PASSWORD: ecs.Secret.fromSecretsManager(dbInstance.secret!, 'password'),
        },
        containerPort: 13000,
      },
      publicLoadBalancer: true,
      assignPublicIp: false,
      taskSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
    });

    fargateService.targetGroup.configureHealthCheck({
      path: '/',
      port: '13000',
      healthyHttpCodes: '200-399',
    })

    dbInstance.connections.allowFrom(fargateService.service, ec2.Port.tcp(5432), 'Allow ECS service to access RDS');

    new cdk.CfnOutput(this, 'LoadBalancerDNS', {
      value: fargateService.loadBalancer.loadBalancerDnsName,
      description: 'NocoBase Application Load Balancer DNS Name',
      exportName: 'NocoBaseALBDNS',
    });

  }
}
