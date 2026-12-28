import * as path from "node:path";
import { CfnOutput, Duration, Fn, RemovalPolicy, SecretValue, Stack, StackProps, Tags } from "aws-cdk-lib";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as apigwv2 from "aws-cdk-lib/aws-apigatewayv2";
import * as apigwv2Integrations from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import * as cloudwatchActions from "aws-cdk-lib/aws-cloudwatch-actions";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as lambdaNodejs from "aws-cdk-lib/aws-lambda-nodejs";
import * as route53 from "aws-cdk-lib/aws-route53";
import * as route53Targets from "aws-cdk-lib/aws-route53-targets";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as s3deploy from "aws-cdk-lib/aws-s3-deployment";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import * as sns from "aws-cdk-lib/aws-sns";
import * as snsSubscriptions from "aws-cdk-lib/aws-sns-subscriptions";
import * as synthetics from "aws-cdk-lib/aws-synthetics";
import { Construct } from "constructs";

export interface MartianSiteStackProps extends StackProps {
  canaryAlarmEmail?: string;
  certificateArn: string;
  hostedZoneDomainName: string;
  hostedZoneId: string;
  mackerelDeploymentEnvironment?: string;
  mackerelServiceVersion?: string;
  siteAssetsPath?: string;
  siteDomainName: string;
}

const MACKEREL_API_KEY_SECRET_NAME = "/martian-imperial-year-table/martian_api/mackerel_api_key";
const MACKEREL_API_KEY_SECRET_PLACEHOLDER = "__SET_IN_AWS_SECRETS_MANAGER__";

export class MartianSiteStack extends Stack {
  constructor(scope: Construct, id: string, props: MartianSiteStackProps) {
    super(scope, id, props);
    Tags.of(this).add("Service", "martian-imperial-year-table");

    const siteAssetsPath = props.siteAssetsPath ?? path.resolve(__dirname, "../../dist");

    const hostedZone = route53.HostedZone.fromHostedZoneAttributes(this, "HostedZone", {
      hostedZoneId: props.hostedZoneId,
      zoneName: props.hostedZoneDomainName,
    });

    const certificate = acm.Certificate.fromCertificateArn(this, "SiteCertificate", props.certificateArn);
    const apiLambdaEnvironment: Record<string, string> = {};

    if (props.mackerelDeploymentEnvironment !== undefined) {
      apiLambdaEnvironment.MACKEREL_DEPLOYMENT_ENVIRONMENT = props.mackerelDeploymentEnvironment;
    }
    if (props.mackerelServiceVersion !== undefined) {
      apiLambdaEnvironment.MACKEREL_SERVICE_VERSION = props.mackerelServiceVersion;
    }

    const mackerelApiKeySecret = new secretsmanager.Secret(this, "MackerelApiKeySecret", {
      description: "Mackerel API key for martian_api tracing export",
      removalPolicy: RemovalPolicy.RETAIN,
      secretName: MACKEREL_API_KEY_SECRET_NAME,
      secretStringValue: SecretValue.unsafePlainText(MACKEREL_API_KEY_SECRET_PLACEHOLDER),
    });

    apiLambdaEnvironment.MACKEREL_API_KEY_SECRET_ARN = mackerelApiKeySecret.secretArn;

    const siteBucket = new s3.Bucket(this, "SiteBucket", {
      autoDeleteObjects: false,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.RETAIN,
      versioned: true,
    });

    const apiLambda = new lambdaNodejs.NodejsFunction(this, "ApiLambda", {
      bundling: {
        commandHooks: {
          beforeBundling(inputDir: string): string[] {
            return [`npm --prefix "${inputDir}" run -w imperial_calendar build`];
          },
          beforeInstall(): string[] {
            return [];
          },
          afterBundling(): string[] {
            return [];
          },
        },
        banner: "const __lambdaImportMetaUrl = require('node:url').pathToFileURL(__filename).href;",
        define: {
          // CJS bundle 內の依存ライブラリにも有效な file URL を渡す
          "import.meta.url": "__lambdaImportMetaUrl",
        },
        format: lambdaNodejs.OutputFormat.CJS,
        target: "node24",
      },
      depsLockFilePath: path.resolve(__dirname, "../../package-lock.json"),
      entry: path.resolve(__dirname, "../../packages/martian_api/src/index.ts"),
      environment: apiLambdaEnvironment,
      handler: "handler",
      memorySize: 256,
      projectRoot: path.resolve(__dirname, "../.."),
      reservedConcurrentExecutions: 10,
      runtime: lambda.Runtime.NODEJS_24_X,
      timeout: Duration.seconds(10),
    });

    mackerelApiKeySecret.grantRead(apiLambda);

    const httpApi = new apigwv2.HttpApi(this, "ImperialCalendarHttpApi", {
      createDefaultStage: true,
      defaultIntegration: new apigwv2Integrations.HttpLambdaIntegration("DefaultLambdaIntegration", apiLambda),
    });

    const defaultStage = httpApi.defaultStage!.node.defaultChild as apigwv2.CfnStage;
    defaultStage.defaultRouteSettings = {
      throttlingBurstLimit: 20,
      throttlingRateLimit: 10,
    };

    const apiOriginDomainName = Fn.select(2, Fn.split("/", httpApi.apiEndpoint));

    const spaRewriteFunction = new cloudfront.Function(this, "SpaRewriteFunction", {
      code: cloudfront.FunctionCode.fromInline(`
function handler(event) {
  var request = event.request;
  var uri = request.uri || "/";

  if (uri.startsWith("/api/")) {
    return request;
  }

  if (uri === "/mcp") {
    return request;
  }

  if (uri.endsWith("/")) {
    request.uri = uri + "index.html";
    return request;
  }

  if (uri.indexOf(".") === -1) {
    request.uri = "/index.html";
  }

  return request;
}
`),
    });

    const contentSecurityPolicy = [
      "default-src 'self'",
      "script-src 'self' https://www.googletagmanager.com",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https://www.googletagmanager.com https://*.google-analytics.com",
      "connect-src 'self' https://www.googletagmanager.com https://*.google-analytics.com https://*.google.com https://otlp-vaxila.mackerelio.com",
      "font-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-src 'none'",
      "frame-ancestors 'none'",
    ].join("; ");

    const responseHeadersPolicy = new cloudfront.ResponseHeadersPolicy(this, "SiteResponseHeadersPolicy", {
      securityHeadersBehavior: {
        contentSecurityPolicy: { contentSecurityPolicy, override: true },
        contentTypeOptions: { override: true },
        frameOptions: { frameOption: cloudfront.HeadersFrameOption.DENY, override: true },
        referrerPolicy: {
          referrerPolicy: cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
          override: true,
        },
        strictTransportSecurity: { accessControlMaxAge: Duration.days(365), override: true },
      },
    });

    const distribution = new cloudfront.Distribution(this, "SiteDistribution", {
      certificate,
      comment: "martian_imperial_year_table static site",
      defaultRootObject: "index.html",
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        functionAssociations: [
          {
            eventType: cloudfront.FunctionEventType.VIEWER_REQUEST,
            function: spaRewriteFunction,
          },
        ],
        responseHeadersPolicy,
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      },
      additionalBehaviors: {
        graphql: {
          origin: new origins.HttpOrigin(apiOriginDomainName),
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          responseHeadersPolicy,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        },
        "api/*": {
          origin: new origins.HttpOrigin(apiOriginDomainName),
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          responseHeadersPolicy,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        },
        mcp: {
          origin: new origins.HttpOrigin(apiOriginDomainName),
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          responseHeadersPolicy,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        },
      },
      domainNames: [props.siteDomainName],
      minimumProtocolVersion: cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
      priceClass: cloudfront.PriceClass.PRICE_CLASS_200,
    });

    new s3deploy.BucketDeployment(this, "DeploySiteAssets", {
      destinationBucket: siteBucket,
      distribution,
      distributionPaths: ["/*"],
      exclude: ["widget", "widget/*", "widget/**"],
      prune: true,
      sources: [s3deploy.Source.asset(siteAssetsPath)],
    });

    // 本番DNSを舊stackから外す際、CloudFormationによるA/AAAA削除を防ぐ。
    const siteAliasARecord = new route53.ARecord(this, "SiteAliasARecord", {
      recordName: props.siteDomainName,
      target: route53.RecordTarget.fromAlias(new route53Targets.CloudFrontTarget(distribution)),
      zone: hostedZone,
    });
    siteAliasARecord.applyRemovalPolicy(RemovalPolicy.RETAIN);

    const siteAliasAaaaRecord = new route53.AaaaRecord(this, "SiteAliasAaaaRecord", {
      recordName: props.siteDomainName,
      target: route53.RecordTarget.fromAlias(new route53Targets.CloudFrontTarget(distribution)),
      zone: hostedZone,
    });
    siteAliasAaaaRecord.applyRemovalPolicy(RemovalPolicy.RETAIN);

    new CfnOutput(this, "CloudFrontDomainName", {
      value: distribution.distributionDomainName,
    });

    new CfnOutput(this, "SiteBucketName", {
      value: siteBucket.bucketName,
    });

    new CfnOutput(this, "HttpApiId", {
      value: httpApi.apiId,
    });

    new CfnOutput(this, "ApiBaseUrl", {
      value: `https://${props.siteDomainName}/api`,
    });

    new CfnOutput(this, "McpUrl", {
      value: `https://${props.siteDomainName}/mcp`,
    });

    new CfnOutput(this, "MackerelApiKeySecretName", {
      value: MACKEREL_API_KEY_SECRET_NAME,
    });

    // aws-cdk-lib 2.261.0 の Runtime には syn-nodejs-puppeteer-17.0 の靜的定數がまだ無いため、
    // Runtime のコンストラクタで直接指定する。
    const transformCheckCanaryRuntime = new synthetics.Runtime(
      "syn-nodejs-puppeteer-17.0",
      synthetics.RuntimeFamily.NODEJS,
    );

    const transformCheckCanary = new synthetics.Canary(this, "ImdtTransformCheckCanary", {
      canaryName: "imdt-transform-check",
      runtime: transformCheckCanaryRuntime,
      schedule: synthetics.Schedule.rate(Duration.minutes(60)),
      timeout: Duration.minutes(5),
      test: synthetics.Test.custom({
        code: synthetics.Code.fromAsset(path.resolve(__dirname, "../canary/transform-check")),
        handler: "transformCheck.handler",
      }),
      environmentVariables: {
        SITE_DOMAIN_NAME: props.siteDomainName,
      },
      failureRetentionPeriod: Duration.days(7),
      successRetentionPeriod: Duration.days(7),
    });

    new CfnOutput(this, "TransformCheckCanaryName", {
      value: transformCheckCanary.canaryName,
    });

    const canaryAlarmTopic = new sns.Topic(this, "TransformCheckCanaryAlarmTopic", {
      displayName: "martian-imperial-year-table transform-check canary alarm",
    });

    if (props.canaryAlarmEmail !== undefined) {
      canaryAlarmTopic.addSubscription(new snsSubscriptions.EmailSubscription(props.canaryAlarmEmail));
    }

    const transformCheckCanaryFailedAlarm = new cloudwatch.Alarm(this, "TransformCheckCanaryFailedAlarm", {
      alarmDescription: "transform-check canary が連續して失敗しました。",
      metric: transformCheckCanary.metricFailed({ period: Duration.minutes(60) }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });

    transformCheckCanaryFailedAlarm.addAlarmAction(new cloudwatchActions.SnsAction(canaryAlarmTopic));
    transformCheckCanaryFailedAlarm.addOkAction(new cloudwatchActions.SnsAction(canaryAlarmTopic));

    new CfnOutput(this, "TransformCheckCanaryAlarmTopicArn", {
      value: canaryAlarmTopic.topicArn,
    });
  }
}
