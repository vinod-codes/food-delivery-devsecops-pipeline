<div align="center">

# 🍔 FoodFleet

**A food delivery demo app with a complete DevSecOps CI/CD pipeline**

[![Node.js](https://img.shields.io/badge/Node.js-24%20LTS-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-5.3-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![Terraform](https://img.shields.io/badge/Terraform-1.17-7B42BC?logo=terraform&logoColor=white)](https://www.terraform.io/)
[![Jenkins](https://img.shields.io/badge/Jenkins-Declarative-0072C6?logo=jenkins&logoColor=white)](https://www.jenkins.io/)
[![Docker](https://img.shields.io/badge/Docker-Multi--stage-2496ED?logo=docker&logoColor=white)](https://www.docker.com/)
[![SonarQube](https://img.shields.io/badge/SonarQube-26.12-4E9BCD?logo=sonarqube&logoColor=white)](https://www.sonarsource.com/products/sonarqube/)
[![Tests](https://img.shields.io/badge/Tests-27%2F27%20passing-brightgreen)](tests/app.test.js)
[![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

[Setup](#setup-instructions) · [Pipeline](#devsecops-workflow) · [Screenshots](#screenshots) · [Testing](#testing) · [Cleanup](#cleanup-instructions)

</div>

FoodFleet is a food delivery demo application with a complete DevSecOps
pipeline: infrastructure as code with Terraform, continuous integration with
Jenkins, code quality with SonarQube, vulnerability scanning with Trivy, and
containerized deployment with Docker on AWS EC2.

The app itself is a small Node.js API: browse restaurants, view menus, place
an order, and check the order status. It is a demo — it has no real payments,
no real riders, and no real restaurants. Its purpose is to give the pipeline
something real to build, test, scan and deploy.

> **Status: not yet deployed.** The code, pipeline and infrastructure in this
> repository have been written and tested locally (see
> [Testing](#testing) and [Screenshots](#screenshots)), but no AWS resources
> have been provisioned and no pipeline run has happened yet. Nothing in this
> README claims a deployment that has not happened.

## Contents

- [Features](#features)
- [Technologies used](#technologies-used)
- [Architecture](#architecture)
- [DevSecOps workflow](#devsecops-workflow)
- [Prerequisites](#prerequisites)
- [Repository structure](#repository-structure)
- [Setup instructions](#setup-instructions)
- [Configuration](#configuration)
- [Jenkins pipeline explanation](#jenkins-pipeline-explanation)
- [Security scanning explanation](#security-scanning-explanation)
- [Deployment steps](#deployment-steps)
- [Screenshots](#screenshots)
- [Testing](#testing)
- [Troubleshooting](#troubleshooting)
- [Cleanup instructions](#cleanup-instructions)
- [Author](#author)

## Features

- Restaurant listing with cuisine and area filters
- Menu browsing with a vegetarian-only filter
- Order placement with server-side validation and total calculation; JSON request bodies capped at 100kb, orders capped at 20 items and 20 per item (a dish listed twice is merged into one line, and the cap applies to the merged quantity), malformed JSON answered with a JSON 400, and hardening headers (`nosniff`, frame denial, a `default-src 'none'` Content-Security-Policy, no-store on API responses) on every response. Order placement is rate limited per IP address (30 orders/minute, then 429 with `Retry-After`), and known paths hit with the wrong method return 405 with an `Allow` header instead of a misleading 404. The in-memory order store is capped at 1,000 orders, evicting the oldest first, so a long-running container cannot grow it without bound
- Order lookup by order ID
- `/health` endpoint for Docker healthchecks and deploy verification
- Unit tests covering every endpoint, including error cases
- Multi-stage Docker image running as a non-root user
- Jenkins pipeline with SonarQube quality gate and Trivy scans
- Terraform infrastructure: VPC, subnets, security groups, EC2, IAM
- One-command cleanup to stop AWS charges

## Technologies used

| Layer | Tools |
| --- | --- |
| Application | Node.js 24 LTS, Express 5.3 |
| Testing | Node.js built-in test runner (`node --test`) |
| Containers | Docker (multi-stage build) |
| CI/CD | Jenkins (declarative pipeline) |
| Code quality | SonarQube 26.12.0.136340 Community Build + SonarScanner |
| Security scanning | Trivy 0.77.0 (filesystem + image) |
| Infrastructure | Terraform 1.17.3, AWS provider 5.x (VPC, EC2, IAM) |
| Registry | DockerHub |

## Architecture

```mermaid
flowchart LR
    Dev["Developer pushes to GitHub"] --> Jenkins["Jenkins CI server on EC2"]
    Jenkins --> Test["Install deps + unit tests"]
    Test --> Sonar["SonarQube analysis + quality gate"]
    Sonar --> TrivyFS["Trivy filesystem scan"]
    TrivyFS --> Build["Docker build"]
    Build --> TrivyImg["Trivy image scan"]
    TrivyImg --> Hub["Push image to DockerHub"]
    Hub --> Deploy["Deploy container on EC2"]
    Deploy --> Health["Health check on :3000/health"]
    Health --> Users["FoodFleet app live"]
```

Infrastructure layout (provisioned by Terraform):

```text
AWS VPC 10.0.0.0/16
├── Public subnet 10.0.1.0/24  (Jenkins + app host, Internet Gateway)
│   └── EC2 host (t3.large)
│       ├── Jenkins      :8080
│       ├── SonarQube   :9000
│       ├── Trivy       (CLI)
│       ├── Docker      (daemon)
│       └── FoodFleet   :3000  (container)
└── Private subnet 10.0.2.0/24 (reserved, no internet route)
```

Design note: Jenkins, SonarQube and the app share one EC2 host to keep the
demo cheap and simple. This is not a production layout — in production each
service would run separately. The private subnet is reserved for a future
database tier and has no internet route on purpose.

## DevSecOps workflow

Every push to the `main` branch runs the pipeline in this order:

1. **Clean workspace** — start from a fresh directory.
2. **Checkout** — pull the latest code from GitHub.
3. **Install dependencies** — `npm ci`.
4. **Unit tests** — `npm test` must pass, or the build stops.
5. **SonarQube analysis** — static code analysis of `src/`.
6. **Quality gate** — the pipeline waits for SonarQube's verdict and fails
   if the gate fails.
7. **Trivy filesystem scan** — scans the code and dependencies for known
   vulnerabilities (HIGH and CRITICAL reported).
8. **Docker build** — multi-stage image, tagged with the build number.
9. **Trivy image scan** — scans the built image before it goes anywhere.
10. **Push to DockerHub** — image published with build-number and `latest` tags.
11. **Deploy to EC2** — pulls the new image and restarts the container.
12. **Health check** — curls `/health` up to 6 times; a failed check fails
    the build.

Security is a gate, not an afterthought: a failing test, a failing quality
gate, or a failed health check stops the pipeline before the new version goes
live. The Trivy image scan is also a gate: fixable HIGH/CRITICAL findings
fail the build before the push (see
[Security scanning](#security-scanning-explanation)).

## Prerequisites

To run the app locally:

- Node.js 22 or newer, npm (Node 22, 24 and 26 are the supported LTS lines; the Docker image and Jenkins use Node 24)

To run the full pipeline:

- An AWS account with a payment method (the infrastructure is chargeable)
- Terraform 1.16 or newer
- A DockerHub account (for the image registry)
- A SonarQube server — installed automatically as Docker containers
  (SonarQube Community Build 26.12 + PostgreSQL 18) by
  `scripts/install-tools.sh` on the EC2 host. First login is `admin` /
  `admin`; change it immediately. The database password is generated on the
  host and stored in `/root/sonarqube-db-password.txt`.

## Repository structure

```text
.
├── src/
│   ├── app.js            # Express app: routes, validation, order logic
│   ├── data.js           # Demo restaurants and menus
│   └── server.js         # Entry point (listens on PORT, default 3000)
├── tests/
│   └── app.test.js       # API tests (node --test, no test framework)
├── terraform/
│   ├── versions.tf       # Terraform + provider versions
│   ├── variables.tf      # Inputs (SSH CIDR is required on purpose)
│   ├── network.tf        # VPC, subnets, gateway, routes, security groups
│   ├── compute.tf        # EC2 host + user data
│   ├── iam.tf            # Least-privilege IAM role (logs + SSM only)
│   ├── outputs.tf        # Instance IP, app/Jenkins/SonarQube URLs
│   ├── README.md         # Terraform module notes
│   ├── .terraform.lock.hcl
│   └── terraform.tfvars.example
├── docs/
│   └── screenshots/    # SVG transcripts of real local runs (tests, app, terraform)
├── scripts/
│   ├── install-tools.sh  # Installs Docker, Java, Jenkins, Node, Trivy
│   └── destroy.sh        # terraform destroy + local Docker cleanup
├── Dockerfile            # Multi-stage build, non-root user, healthcheck
├── .dockerignore         # Keeps node_modules, Terraform state and docs out of the build context
├── Jenkinsfile           # Declarative pipeline (see workflow above)
├── sonar-project.properties
├── .trivyignore          # Empty by design; add CVEs only with a reason
├── .gitignore
├── package.json
├── package-lock.json
├── LICENSE
└── README.md
```

## Setup instructions

### 1. Run the app locally

```bash
npm install
npm start
# open http://localhost:3000/health
# open http://localhost:3000/api/restaurants
```

### 2. Run the tests

```bash
npm test
```

### 3. Run it in Docker (needs Docker installed)

```bash
docker build -t foodfleet .
docker run -d --name foodfleet -p 3000:3000 foodfleet
curl http://localhost:3000/health
```

The image pins Node.js 24.24.0 in both build stages — see the comment at
the top of `Dockerfile`. That is the 9 December 2026 security release for
the 24.x Maintenance LTS line, fixing the December 2026 CVE batch across
the 22.x, 24.x and 26.x lines. Node.js 26.15.0 is the Active LTS line;
move the image to 26.x only after the test suite has been run on it.

## Configuration

The app reads one environment variable:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Port the app listens on |

Terraform variables live in `terraform/variables.tf`. Copy the example file
and fill in your own values:

```bash
cd terraform
cp terraform.tfvars.example terraform.tfvars
```

The important ones:

| Variable | Notes |
| --- | --- |
| `allowed_ssh_cidr` | **Required.** Your public IP in CIDR form, e.g. `203.0.113.10/32`. SSH is open only to this address. |
| `allowed_ui_cidr` | Who can reach Jenkins (8080), SonarQube (9000) and the app (3000). Required — set it to your office/VPN CIDR; `0.0.0.0/0` is rejected because Jenkins and SonarQube are admin UIs. |
| `instance_type` | Default `t3.large`. Jenkins + SonarQube + Docker need at least 8 GB RAM; do not go smaller. |
| `key_name` | Name of an existing EC2 key pair. Leave empty to use SSM Session Manager only. |

No AWS keys, passwords, registry credentials or API tokens are stored in this
repository. Jenkins credentials (SonarQube token, DockerHub login, EC2 SSH
key) live in Jenkins itself, referenced by ID only.

## Jenkins pipeline explanation

The pipeline is defined in `Jenkinsfile` (declarative syntax). Before the
first run, configure Jenkins once:

**Tools** (Manage Jenkins → Tools): `jdk21` (Temurin 21), `node24`
(Node.js 24 LTS), `sonar-scanner`, `docker` (Docker CLI).

**Credentials** (Manage Jenkins → Credentials):

| ID | Kind | Purpose |
| --- | --- | --- |
| `sonar-token` | Secret text | SonarQube user token |
| `docker-creds` | Username with password | DockerHub login |
| `ec2-ssh-key` | SSH username with private key | SSH into the EC2 host |

**SonarQube server** (Manage Jenkins → System): add a server named
`sonar-server` pointing at `http://<EC2-IP>:9000` with the `sonar-token`
credential, and create a webhook in SonarQube to
`http://<EC2-IP>:8080/sonarqube-webhook/` so the quality gate can report back.

**Job parameters** (set on the pipeline job): `DOCKERHUB_USER` (your DockerHub
username), `EC2_HOST` (public IP/DNS of the EC2 host), `EC2_USER` (usually
`ubuntu`), `SONAR_PROJECT_KEY` (default `foodfleet`).

The image is tagged with the Jenkins build number and `latest`. The deploy
stage pulls the new image on the EC2 host, replaces the running container,
and the health check stage verifies `/health` before the build is marked
successful.

## Security scanning explanation

Two Trivy scans run in the pipeline (Trivy 0.77.0, released 1 December 2026
— the version installed by `scripts/install-tools.sh` from the Trivy apt
repository):

- **Filesystem scan** (`trivy fs .`) runs after the tests. It scans the
  source code and installed npm dependencies for known vulnerabilities.
- **Image scan** (`trivy image <image>:<tag>`) runs after the Docker build.
  It scans the operating system packages and libraries inside the final
  image.

Both scans report HIGH and CRITICAL findings and save the reports as build
artifacts (`trivy-fs-report.txt`, `trivy-image-report.txt`). The filesystem
scan is report-only (`--exit-code 0`): the dependency tree is small and
pinned, and findings are reviewed from the archived report. The image scan
is the enforcement gate (`--exit-code 1 --ignore-unfixed`): a HIGH or
CRITICAL finding with a fix available fails the build and the image is
never pushed, while CVEs with no patch yet do not block forever. The report
is archived before the gate verdict is applied, so a blocked build still
shows exactly what to fix.

If a finding is a false positive or a risk you have read and accepted, add
the CVE to `.trivyignore` with a comment explaining why. Never add a CVE
blindly.

Other security choices in this project:

- SSH is open only to the CIDR you set in `allowed_ssh_cidr`.
- The EC2 instance role has no `AdministratorAccess`. It can only write
  CloudWatch Logs and use SSM Session Manager — it cannot create or delete
  other AWS resources.
- The Docker image runs as the non-root `node` user and has a healthcheck.
- The private subnet has no internet route, so a future database tier placed
  there cannot be reached from the internet.
- No secrets are committed anywhere in this repository.

## Deployment steps

1. Provision the infrastructure:

   ```bash
   cd terraform
   terraform init
   terraform plan
   terraform apply
   ```

   Note the `app_url`, `jenkins_url` and `sonarqube_url` outputs. The
   `install-tools.sh` user data script installs Docker, Java 21, Jenkins,
   Node.js 24, SonarQube, PostgreSQL and Trivy on first boot (takes a few
   minutes).
2. Wait for the tools to finish installing, then open Jenkins at the printed
   URL. Get the initial admin password from the host:
   `sudo cat /var/lib/jenkins/secrets/initialAdminPassword`.
3. Configure Jenkins tools, credentials and the SonarQube server as described
   above.
4. Create a pipeline job pointing at this repository and set the job
   parameters (`DOCKERHUB_USER`, `EC2_HOST`, `EC2_USER`).
5. Run **Build Now**. The pipeline tests, scans, builds, pushes and deploys.
6. Open the app URL from the Terraform outputs and check `/health`.

## Screenshots

Real output from running the project locally (tests, app and Terraform
re-run on 2 January 2027). These are
terminal transcripts rendered as SVG — the text is the verbatim output of
the commands shown.

### Unit tests — 27/27 passing (2 Jan 2027)

![npm test output](docs/screenshots/01-npm-test.svg)

The 2 January 2027 run covers all 27 tests, including the new unpaired-surrogate customer-name test (half of a surrogate pair from a truncated emoji is stripped, whole emoji kept), the joiner-character customer-name test (zero-width joiner/non-joiner kept in names, bidi overrides still stripped), the repeated-filter test (a filter given twice, such as ?cuisine=Biryani&cuisine=Pizza, is rejected with 400 instead of silently matching nothing), the menu veg-filter validation test (a typo such as ?veg=treu is rejected with 400 instead of silently returning the full menu), plus the lower-case
order-ID lookup, filter/ID values with stray spaces/case, a clear
400 for a missing, blank or non-string `menuItemId`, and customer-name
normalisation (control/format characters stripped, repeated whitespace
collapsed) with unknown `menuItemId` values echoed trimmed in errors.

### App running locally — health check and order flow

![FoodFleet app running locally](docs/screenshots/02-app-live.svg)

### Terraform — formatting and validation

![Terraform fmt and validate](docs/screenshots/03-terraform-validate.svg)

### What is not screenshotted

Jenkins pipeline runs, Docker builds, SonarQube analysis and Trivy scans
cannot run on this machine (no Docker, Jenkins or SonarQube here, and no AWS
account has been provisioned), so there are no screenshots of them — and none
have been faked. They will be added after the first real pipeline run.

## Testing

Local tests run with Node's built-in runner — no test framework is needed:

```bash
npm test
```

The test suite (`tests/app.test.js`, run with `node --test tests/app.test.js`)

- `/health` returns `ok`
- Restaurant listing and cuisine/area filters (stray spaces and case in
  filter values are ignored)
- Single restaurant lookup (including 404)
- Menu listing and the vegetarian filter
- Order creation with correct total calculation
- Order lookup by ID (including 404, and lower-case IDs typed from a
  receipt still finding the order)
- Rejection of bad orders: empty items, unknown restaurant, unknown menu
  item, quantity below 1 (including fractional quantities)
- A dish listed twice is merged into one line, and the per-item cap
  applies to the merged quantity; order-size caps (20 items, 20 per item)
  are enforced
- Hardening headers on every response (`nosniff`, frame denial, CSP,
  no-store on API responses, no `X-Powered-By`)
- Malformed JSON is answered with a JSON 400; unknown routes with a
  JSON 404
- The in-memory order store evicts the oldest order past its 1,000 cap
- Oversized JSON bodies are rejected with a 413 JSON error
- Wrong-method requests to known paths return 405 with an `Allow` header
- Order placement is rate limited per IP (429 with `Retry-After` past
  30 orders/minute)
- Restaurant and menu item IDs with stray spaces (copied from a listing)
  still resolve, in lookups and in order placement
- A missing, blank or non-string `menuItemId` is rejected with a clear
  400 naming the field, not reported as an unknown dish

Also run before every push:

```bash
terraform -chdir=terraform fmt -check
terraform -chdir=terraform init
terraform -chdir=terraform validate
```

## Troubleshooting

| Problem | What to check |
| --- | --- |
| `npm test` fails | Run `npm install` first; requires Node.js 22+. |
| Jenkins cannot find `node24` / `jdk21` | The tool names in Manage Jenkins → Tools must match the names in `Jenkinsfile` exactly. |
| SonarQube stage hangs | The SonarQube webhook URL must point at Jenkins (`/sonarqube-webhook/`), and Jenkins must be reachable from SonarQube. |
| Quality gate fails | Open the SonarQube dashboard, read the failing conditions (coverage, duplications, issues), fix the code, and rebuild. |
| Trivy reports HIGH/CRITICAL findings | Read the report. Fix by updating the dependency or base image; only use `.trivyignore` for findings you have read and accepted. |
| Docker push fails with "denied" | Check the `docker-creds` credential in Jenkins and that `DOCKERHUB_USER` matches the DockerHub account. |
| Deploy stage cannot SSH | Check the `ec2-ssh-key` credential, the `EC2_HOST` parameter, and that your IP is in `allowed_ssh_cidr`. |
| App container exits immediately | `docker logs foodfleet` on the host. Common cause: port 3000 already in use by an old container. |
| `terraform plan` asks for `allowed_ssh_cidr` | It has no default on purpose. Set it in `terraform.tfvars` to your public IP. |

## Cleanup instructions

**Do this when you are done — the EC2 instance and EBS volume keep charging
while they exist.**

```bash
./scripts/destroy.sh
```

This runs `terraform destroy` (deletes the EC2 host, VPC, security groups and
IAM role) and removes local FoodFleet Docker containers and images. After it
finishes, check the AWS console (EC2, VPC, EBS) to confirm nothing is left
running.

Estimated cost while running: a `t3.large` instance in `ap-south-1` costs
roughly Rs 5,500-6,500 a month if left running 24/7, plus EBS storage. A
weekend of learning costs roughly Rs 400-500. Never leave the host running
between sessions.

## Author

**Vinod G**

FoodFleet is a demo project built for learning DevOps. It is not affiliated
with any real food delivery company, and it uses no third-party branding or
assets.
