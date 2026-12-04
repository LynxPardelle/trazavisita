import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync, rmdirSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const repository = 'LynxPardelle/trazavisita';
const region = 'us-east-1';
const account = '765932874577';
const environmentBranches = {development: 'development', testing: 'testing', production: 'main'};
const prefix = 'repo:LynxPardelle@74871143/trazavisita@1464552661';
const certificate = 'arn:aws:acm:us-east-1:765932874577:certificate/4b008cec-97a6-447e-bf2f-9165e435b363';
const zone = 'Z05088763QG63CC5SE7PN';
const bucket = 'aws-sam-cli-managed-default-samclisourcebucket-obthkeitxden';
const provider = 'arn:aws:iam::' + account + ':oidc-provider/token.actions.githubusercontent.com';
const key = 'arn:aws:kms:us-east-1:765932874577:key/72af7a7d-f406-4e05-8b6d-4bb84391a884';

const doc = (...Statement) => ({Version: '2012-10-17', Statement});
const allow = (Sid, Action, Resource, Condition) => ({
  Sid, Effect: 'Allow', Action, Resource, ...(Condition && {Condition}),
});

export function policyBundle(stage) {
  if (!Object.hasOwn(environmentBranches, stage)) throw new Error('Ambiente desconocido.');
  const name = 'trazavisita-' + stage;
  const cfn = 'arn:aws:cloudformation:' + region + ':' + account + ':stack/';
  const roleArn = role => 'arn:aws:iam::' + account + ':role/' + role;
  const stacks = [cfn + name + '/*', cfn + name + '-web/*'];
  const deployName = name + '-github';
  const executionName = name + '-cfn';
  const executionArn = roleArn(executionName);
  const artifactPrefix = 'trazavisita/' + stage;
  const bucketArn = 'arn:aws:s3:::' + bucket;
  const packages = bucketArn + '/' + artifactPrefix + '/*';
  const kmsCondition = {
    StringEquals: {'kms:ViaService': 's3.' + region + '.amazonaws.com'},
    StringLike: {'kms:EncryptionContext:aws:s3:arn': packages},
  };
  const functions = ['HealthFunction','SessionFunction','DispatchFunction','EvidenceFunction','web-WebFunction']
    .map(logical => 'arn:aws:lambda:' + region + ':' + account + ':function:' + name + '-' + logical + '-*');
  const execution = {
    name: executionName,
    trust: doc({Effect: 'Allow', Principal: {Service: 'cloudformation.amazonaws.com'}, Action: 'sts:AssumeRole'}),
    policy: doc(
      allow('UpdateExistingProductFunctions', [
        'lambda:GetFunction','lambda:GetFunctionConfiguration','lambda:GetRuntimeManagementConfig',
        'lambda:ListTags','lambda:UpdateFunctionCode','lambda:UpdateFunctionConfiguration',
      ], functions),
      allow('ReadPackages', ['s3:GetObject','s3:GetObjectVersion'], packages),
      allow('DecryptPackagesOnlyThroughS3', 'kms:Decrypt', key, kmsCondition),
    ),
  };
  const deploy = {
    name: deployName,
    trust: doc({
      Effect: 'Allow', Principal: {Federated: provider}, Action: 'sts:AssumeRoleWithWebIdentity',
      Condition: {StringEquals: {
        'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
        'token.actions.githubusercontent.com:sub': prefix + ':environment:' + stage,
      }},
    }),
    policy: doc(
      allow('InspectProductStacks', [
        'cloudformation:DescribeStacks','cloudformation:DescribeStackEvents','cloudformation:DescribeStackResources',
        'cloudformation:ListStackResources','cloudformation:GetTemplateSummary','cloudformation:GetTemplate',
        'cloudformation:DescribeChangeSet',
      ], stacks),
      allow('PrepareDeliveryWithBoundedExecutionRole', 'cloudformation:CreateChangeSet', stacks, {
        ArnEquals: {'cloudformation:RoleArn': executionArn},
        StringLike: {'cloudformation:ChangeSetName': 'samcli-deploy*'},
      }),
      allow('TransformSAM', 'cloudformation:CreateChangeSet', 'arn:aws:cloudformation:' + region + ':aws:transform/Serverless-2016-10-31'),
      allow('ApplyOrDiscardDelivery', ['cloudformation:ExecuteChangeSet','cloudformation:DeleteChangeSet'], stacks, {
        StringLike: {'cloudformation:ChangeSetName': 'samcli-deploy*'},
      }),
      allow('PassOnlyExecutionRole', 'iam:PassRole', executionArn, {
        StringEquals: {'iam:PassedToService': 'cloudformation.amazonaws.com'},
      }),
      allow('LocateArtifactBucket', 's3:GetBucketLocation', bucketArn),
      allow('ListOnlyReleasePrefix', 's3:ListBucket', bucketArn, {
        StringLike: {'s3:prefix': [artifactPrefix, artifactPrefix + '/*']},
      }),
      allow('ReadWritePackages', ['s3:GetObject','s3:GetObjectVersion','s3:PutObject','s3:AbortMultipartUpload'], packages),
      allow('EncryptPackagesOnlyThroughS3', ['kms:GenerateDataKey','kms:Decrypt'], key, kmsCondition),
    ),
  };
  return {execution, deploy, variables: {
    AWS_REGION: region, AWS_CFN_ROLE_ARN: executionArn, AWS_DEPLOY_ROLE_ARN: roleArn(deployName),
    SAM_ARTIFACT_BUCKET: bucket, WEB_HOSTED_ZONE_ID: zone, WEB_CERTIFICATE_ARN: certificate,
  }};
}

function command(binary, args) {
  return execFileSync(binary, args, {encoding: 'utf8', stdio: ['ignore','pipe','pipe']}).trim();
}
function aws(...args) {
  const data = command('aws', [...args,'--region',region,'--no-cli-pager','--output','json']);
  return data ? JSON.parse(data) : {};
}
const gh = suffix => JSON.parse(command('gh', ['api','repos/' + repository + suffix]));
function check(condition, message) { if (!condition) throw new Error(message); }

function inspect(stage) {
  check(aws('sts','get-caller-identity').Account === account, 'Cuenta AWS inesperada.');
  const oidc = gh('/actions/oidc/customization/sub');
  check(oidc.use_default && oidc.use_immutable_subject && oidc.sub_claim_prefix === prefix, 'Subject de GitHub inesperado.');
  const env = gh('/environments/' + stage);
  const policies = gh('/environments/' + stage + '/deployment-branch-policies?per_page=100');
  check(env.deployment_branch_policy?.custom_branch_policies && policies.total_count === 1 &&
    policies.branch_policies[0].type === 'branch' && policies.branch_policies[0].name === environmentBranches[stage],
    'El environment debe estar restringido a su rama exacta.');
  const providerInfo = aws('iam','get-open-id-connect-provider','--open-id-connect-provider-arn',provider);
  check(providerInfo.Url.replace(/^https:\/\//,'') === 'token.actions.githubusercontent.com' &&
    providerInfo.ClientIDList.includes('sts.amazonaws.com'), 'Proveedor OIDC inesperado.');
}

function reconcile(stage, bundle) {
  const dir = mkdtempSync(join(tmpdir(), 'trazavisita-iam-'));
  const temporaryPolicies = [];
  try {
    for (const role of [bundle.execution, bundle.deploy]) {
      const trust = join(dir, role.name + '-trust.json');
      const policy = join(dir, role.name + '-delivery.json');
      temporaryPolicies.push(trust, policy);
      writeFileSync(trust, JSON.stringify(role.trust));
      writeFileSync(policy, JSON.stringify(role.policy));
      let current;
      try { current = aws('iam','get-role','--role-name',role.name).Role; }
      catch (e) { if (!String(e.stderr).includes('NoSuchEntity')) throw e; }
      if (current) {
        check(['Product=trazavisita','Stage=' + stage,'ManagedBy=trazavisita-bootstrap'].every(tag =>
          current.Tags?.some(t => t.Key + '=' + t.Value === tag)), 'Rol existente ajeno a este bootstrap.');
        check(aws('iam','list-attached-role-policies','--role-name',role.name).AttachedPolicies.length === 0 &&
          aws('iam','list-role-policies','--role-name',role.name).PolicyNames.every(n => n === 'Delivery'),
          'El rol contiene políticas externas. Revisa el propietario.');
        aws('iam','update-assume-role-policy','--role-name',role.name,'--policy-document','file://' + trust);
      } else {
        aws('iam','create-role','--role-name',role.name,'--assume-role-policy-document','file://' + trust,
          '--tags','Key=Product,Value=trazavisita','Key=Stage,Value=' + stage,'Key=ManagedBy,Value=trazavisita-bootstrap');
      }
      aws('iam','put-role-policy','--role-name',role.name,'--policy-name','Delivery','--policy-document','file://' + policy);
    }
    for (const [name,value] of Object.entries(bundle.variables)) {
      command('gh', ['variable','set',name,'--repo',repository,'--env',stage,'--body',value]);
    }
    const installed = gh('/environments/' + stage + '/variables?per_page=100').variables;
    check(Object.entries(bundle.variables).every(([name,value]) => installed.some(v => v.name === name && v.value === value)),
      'La verificación de variables del environment falló.');
    console.log(stage + ': dos roles y seis variables configurados.');
  } finally {
    for (const file of temporaryPolicies) rmSync(file, {force: true});
    rmdirSync(dir);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [stage,flag,...other] = process.argv.slice(2);
  const bundle = policyBundle(stage);
  check(!other.length && [undefined,'--apply'].includes(flag), 'Uso: ci-roles.mjs <ambiente> [--apply]');
  inspect(stage);
  if (flag === '--apply') reconcile(stage, bundle);
  else console.log(JSON.stringify(bundle, null, 2));
}
