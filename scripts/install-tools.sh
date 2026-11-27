#!/bin/bash
# FoodFleet — install Jenkins, Java 17, Node.js 20, Docker and Trivy on Ubuntu 22.04.
# Used in two ways:
#   1. As Terraform user_data for the EC2 host (runs automatically on first boot).
#   2. Manually on any Ubuntu 22.04 host: sudo bash scripts/install-tools.sh
# No credentials are used or stored by this script.
set -euxo pipefail

export DEBIAN_FRONTEND=noninteractive

apt-get update -y
apt-get install -y ca-certificates curl gnupg lsb-release wget apt-transport-https software-properties-common

# Docker
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
chmod a+r /etc/apt/keyrings/docker.gpg
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $(lsb_release -cs) stable" > /etc/apt/sources.list.d/docker.list

# Jenkins
curl -fsSL https://pkg.jenkins.io/debian-stable/jenkins.io-2023.key | tee /usr/share/keyrings/jenkins-keyring.asc > /dev/null
echo "deb [signed-by=/usr/share/keyrings/jenkins-keyring.asc] https://pkg.jenkins.io/debian-stable binary/" > /etc/apt/sources.list.d/jenkins.list

# Node.js 20 LTS
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -

# Trivy
curl -fsSL https://aquasecurity.github.io/trivy-repo/deb/public.key | gpg --dearmor -o /usr/share/keyrings/trivy.gpg
echo "deb [signed-by=/usr/share/keyrings/trivy.gpg] https://aquasecurity.github.io/trivy-repo/deb $(lsb_release -sc) main" > /etc/apt/sources.list.d/trivy.list

apt-get update -y
apt-get install -y docker-ce docker-ce-cli containerd.io fontconfig openjdk-17-jre jenkins nodejs trivy

systemctl enable --now docker
systemctl enable --now jenkins
usermod -aG docker jenkins || true
systemctl restart jenkins || true

echo "FoodFleet tools installed."
java -version
node --version
docker --version
trivy --version
