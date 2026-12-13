# FoodFleet — Terraform notes

This folder provisions the AWS infrastructure for the FoodFleet demo:
one EC2 host (Jenkins, SonarQube, Trivy, Docker, app) inside a VPC with a
public and a private subnet.

## Files

| File | Purpose |
| --- | --- |
| `versions.tf` | Terraform and AWS provider versions, local state |
| `variables.tf` | All inputs; SSH is a required variable on purpose |
| `network.tf` | VPC, subnets, Internet Gateway, route tables, security groups |
| `compute.tf` | EC2 host (Ubuntu 24.04, IMDSv2 required, encrypted root volume; user data installs the tools) |
| `iam.tf` | Least-privilege IAM role (CloudWatch Logs + SSM only) |
| `outputs.tf` | Instance IP, app URL, Jenkins URL, SonarQube URL |
| `terraform.tfvars.example` | Example values; copy to `terraform.tfvars` |

## Usage

```bash
cd terraform
cp terraform.tfvars.example terraform.tfvars   # then edit allowed_ssh_cidr
terraform init
terraform fmt
terraform validate
terraform plan
terraform apply
```

## Cost warning

A `t3.large` instance running 24/7 costs roughly Rs 5,500-6,500 a month in
ap-south-1, plus EBS storage. This project creates real, chargeable AWS
resources. Destroy everything when you are done:

```bash
cd ..
./scripts/destroy.sh
```

## Design decisions

- **Single host, not three:** Jenkins, SonarQube and the app share one EC2
  instance to keep the demo cheap. This is not a production layout.
- **Private subnet has no internet route:** it is reserved for a future
  database tier. A database placed there cannot be reached from the internet.
- **No AdministratorAccess:** the instance role can only write logs and use
  SSM Session Manager. It cannot create or delete other AWS resources.
- **Local Terraform state:** state files are git-ignored. Do not commit them.
- **AWS provider pinned to 5.x:** the lock file pins `hashicorp/aws` 5.100.0
  (the latest 5.x release). Provider 6.x is the current major release with
  breaking changes — upgrade only by following the official v6 upgrade
  guide and reviewing `terraform plan` before applying.
