#!/bin/bash
# FoodFleet — install Jenkins, Java 21, Node.js 24, Docker, Trivy, SonarQube and PostgreSQL on Ubuntu 24.04.
# Used in two ways:
#   1. As Terraform user_data for the EC2 host (runs automatically on first boot).
#   2. Manually on any Ubuntu 24.04 host: sudo bash scripts/install-tools.sh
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

# Jenkins. The signing key rotates: jenkins.io-2026.key is current.
# The old 2023 key no longer signs the packages, so apt update fails
# with NO_PUBKEY if it is used.
curl -fsSL https://pkg.jenkins.io/debian-stable/jenkins.io-2026.key | tee /etc/apt/keyrings/jenkins-keyring.asc > /dev/null
echo "deb [signed-by=/etc/apt/keyrings/jenkins-keyring.asc] https://pkg.jenkins.io/debian-stable binary/" > /etc/apt/sources.list.d/jenkins.list

# Node.js 24 LTS
curl -fsSL https://deb.nodesource.com/setup_24.x | bash -

# Trivy
curl -fsSL https://aquasecurity.github.io/trivy-repo/deb/public.key | gpg --dearmor -o /usr/share/keyrings/trivy.gpg
echo "deb [signed-by=/usr/share/keyrings/trivy.gpg] https://aquasecurity.github.io/trivy-repo/deb $(lsb_release -sc) main" > /etc/apt/sources.list.d/trivy.list

apt-get update -y
apt-get install -y docker-ce docker-ce-cli containerd.io fontconfig openjdk-21-jdk jenkins nodejs trivy openssl

systemctl enable --now docker
systemctl enable --now jenkins
usermod -aG docker jenkins || true
systemctl restart jenkins || true

# SonarQube Community Build + PostgreSQL, as Docker containers.
# SonarQube needs a real database for lasting use (the embedded H2 database
# is evaluation-only), and its embedded Elasticsearch needs the host limits
# SonarSource documents: vm.max_map_count at least 524288 and fs.file-max
# at least 131072. With lower values Elasticsearch fails its bootstrap check
# and SonarQube stops right after starting.
# The database password is generated on this host only and stored in a
# root-only file — it is never written into this repository.
sysctl -w vm.max_map_count=524288
sysctl -w fs.file-max=131072
grep -q "vm.max_map_count" /etc/sysctl.conf 2>/dev/null || echo "vm.max_map_count=524288" >> /etc/sysctl.conf
grep -q "fs.file-max" /etc/sysctl.conf 2>/dev/null || echo "fs.file-max=131072" >> /etc/sysctl.conf

docker network create foodfleet 2>/dev/null || true

if [ ! -f /root/sonarqube-db-password.txt ]; then
  openssl rand -hex 16 > /root/sonarqube-db-password.txt
  chmod 600 /root/sonarqube-db-password.txt
fi
SONAR_DB_PASSWORD="$(cat /root/sonarqube-db-password.txt)"

docker run -d --name sonarqube-db --restart unless-stopped \
  --network foodfleet \
  -e POSTGRES_USER=sonar \
  -e POSTGRES_PASSWORD="$SONAR_DB_PASSWORD" \
  -e POSTGRES_DB=sonar \
  -v sonarqube-db-data:/var/lib/postgresql/data \
  postgres:18

# Wait for PostgreSQL to accept connections before starting SonarQube.
for i in $(seq 1 30); do
  if docker exec sonarqube-db pg_isready -U sonar >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

docker run -d --name sonarqube --restart unless-stopped \
  --network foodfleet \
  -p 9000:9000 \
  -e SONAR_JDBC_URL=jdbc:postgresql://sonarqube-db:5432/sonar \
  -e SONAR_JDBC_USERNAME=sonar \
  -e SONAR_JDBC_PASSWORD="$SONAR_DB_PASSWORD" \
  -v sonarqube-data:/opt/sonarqube/data \
  -v sonarqube-logs:/opt/sonarqube/logs \
  -v sonarqube-extensions:/opt/sonarqube/extensions \
  sonarqube:26.12.0.136340-community

echo "SonarQube starting at http://<host-ip>:9000 (default login admin / admin — change it on first login)."
echo "Database password is stored on this host only: /root/sonarqube-db-password.txt"

echo "FoodFleet tools installed."
java -version
node --version
docker --version
trivy --version
