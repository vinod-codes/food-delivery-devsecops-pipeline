#!/bin/bash
# FoodFleet — destroy all AWS resources created by Terraform, and clean up
# local Docker artefacts. Run this when you are done to stop AWS charges.
# Usage: ./scripts/destroy.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

echo "Destroying Terraform infrastructure (this deletes the EC2 host, VPC and all related resources)..."
terraform -chdir="$ROOT/terraform" destroy -auto-approve

echo "Removing local FoodFleet Docker containers and images (if any)..."
docker rm -f foodfleet 2>/dev/null || true
docker rmi foodfleet 2>/dev/null || true
docker image prune -f 2>/dev/null || true

echo "Cleanup complete. Verify in the AWS console that no EC2 instance, VPC or EBS volume is left running."
