#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { NocobaseSelfHostedOnAwsStack } from '../lib/nocobase-self-hosted-on-aws-stack';

const app = new cdk.App();
new NocobaseSelfHostedOnAwsStack(app, 'NocobaseSelfHostedOnAwsStack', {
});
