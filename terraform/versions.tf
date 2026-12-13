# FoodFleet — Terraform and provider requirements.
# Run: terraform init && terraform fmt && terraform validate && terraform plan

terraform {
  required_version = ">= 1.16.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }

  # Local state on purpose: this is a learning project. Do NOT point a shared
  # backend at a real S3 bucket unless you create and own that bucket first.
  # If you later need remote state, add an S3 backend with the native
  # lockfile (use_lockfile = true). The old DynamoDB lock table is
  # deprecated since Terraform 1.11, so do not create one.
}

provider "aws" {
  region = var.aws_region
}
