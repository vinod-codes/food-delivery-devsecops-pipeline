// FoodFleet — declarative CI/CD pipeline with DevSecOps gates.
//
// Required Jenkins setup (one time, see README):
//   Tools:  jdk21 (Temurin 21), node24 (Node.js 24 LTS), sonar-scanner,
//           docker (Docker CLI)
//   Credentials: sonar-token (Secret text, SonarQube token)
//                docker-creds (Username with password, DockerHub)
//                ec2-ssh-key  (SSH Username with private key, EC2 host)
//   System:  SonarQube server named "sonar-server" pointing at your
//            SonarQube dashboard, with a webhook to
//            http://<jenkins-host>:8080/sonarqube-webhook/
//   Parameters (set these on the job, no secrets here):
//     DOCKERHUB_USER   - your DockerHub username (image: <user>/foodfleet)
//     EC2_HOST         - public IP or DNS of the EC2 host running Docker
//     EC2_USER         - SSH user on that host (usually "ubuntu")
//     SONAR_PROJECT_KEY - SonarQube project key, default "foodfleet"
//
// No credential is ever written into this file. Everything sensitive comes
// from Jenkins credentials, referenced by ID only.

pipeline {
    agent any

    tools {
        jdk 'jdk21'
        nodejs 'node24'
    }

    parameters {
        string(name: 'DOCKERHUB_USER', defaultValue: '', description: 'DockerHub username that owns the foodfleet image')
        string(name: 'EC2_HOST', defaultValue: '', description: 'Public IP or DNS name of the EC2 deploy host')
        string(name: 'EC2_USER', defaultValue: 'ubuntu', description: 'SSH user on the EC2 deploy host')
        string(name: 'SONAR_PROJECT_KEY', defaultValue: 'foodfleet', description: 'SonarQube project key')
    }

    environment {
        SCANNER_HOME = tool 'sonar-scanner'
        DOCKER_IMAGE = "${params.DOCKERHUB_USER}/foodfleet"
        DOCKER_TAG   = "${env.BUILD_NUMBER}"
    }

    options {
        // One build at a time: two concurrent builds would race on the
        // same DockerHub tags and the same EC2 deploy target.
        disableConcurrentBuilds()
        timeout(time: 30, unit: 'MINUTES')
        buildDiscarder(logRotator(numToKeepStr: '10'))
        timestamps()
    }

    stages {
        stage('Validate Parameters') {
            steps {
                script {
                    // Fail in seconds with a clear message instead of
                    // failing at the Docker push or SSH deploy stage.
                    if (!params.DOCKERHUB_USER?.trim()) {
                        error 'DOCKERHUB_USER parameter is empty. Set it on the job before building.'
                    }
                    if (!params.EC2_HOST?.trim()) {
                        error 'EC2_HOST parameter is empty. Set it on the job before building.'
                    }
                }
            }
        }

        stage('Clean Workspace') {
            steps {
                cleanWs()
            }
        }

        stage('Checkout from Git') {
            steps {
                checkout scm
            }
        }

        stage('Install Dependencies') {
            steps {
                sh 'npm ci'
            }
        }

        stage('Run Unit Tests') {
            steps {
                sh 'npm test'
            }
        }

        stage('SonarQube Analysis') {
            steps {
                withSonarQubeEnv('sonar-server') {
                    sh """
                        ${SCANNER_HOME}/bin/sonar-scanner \
                          -Dsonar.projectKey=${params.SONAR_PROJECT_KEY} \
                          -Dsonar.projectName=FoodFleet \
                          -Dsonar.sources=src
                    """
                }
            }
        }

        stage('Quality Gate') {
            steps {
                script {
                    timeout(time: 5, unit: 'MINUTES') {
                        waitForQualityGate abortPipeline: true
                    }
                }
            }
        }

        // The filesystem scan is report-only (the dependency tree is
        // small and pinned; findings are reviewed from the archived
        // report). The image scan below is the enforcement gate: it
        // fails the build on fixable HIGH/CRITICAL findings so a
        // vulnerable image is never pushed.
        stage('Trivy Filesystem Scan') {
            steps {
                // Scanners are named explicitly so a Trivy default change
                // cannot silently drop secret or misconfiguration checks.
                sh "trivy fs . --scanners vuln,secret,misconfig --exit-code 0 --severity HIGH,CRITICAL -f table -o trivy-fs-report.txt"
                archiveArtifacts artifacts: 'trivy-fs-report.txt', allowEmptyArchive: true
            }
        }

        stage('Docker Build') {
            steps {
                sh "docker build -t ${DOCKER_IMAGE}:${DOCKER_TAG} ."
                sh "docker tag ${DOCKER_IMAGE}:${DOCKER_TAG} ${DOCKER_IMAGE}:latest"
            }
        }

        stage('Trivy Image Scan') {
            steps {
                // Gate: fail on fixable HIGH/CRITICAL findings.
                // --ignore-unfixed keeps the build green when a CVE
                // has no patched version yet (nothing actionable to
                // do but wait), while anything with a fix available
                // blocks the push until the base image or dependency
                // is updated. The report is archived either way.
                script {
                    // Capture the exit code instead of letting sh fail
                    // the stage immediately, so the report is archived
                    // before the gate verdict is applied.
                    def trivyStatus = sh(
                        script: "trivy image ${DOCKER_IMAGE}:${DOCKER_TAG} --scanners vuln,secret,misconfig --exit-code 1 --ignore-unfixed --severity HIGH,CRITICAL -f table -o trivy-image-report.txt",
                        returnStatus: true)
                    archiveArtifacts artifacts: 'trivy-image-report.txt', allowEmptyArchive: true
                    if (trivyStatus != 0) {
                        error 'Trivy image scan found fixable HIGH/CRITICAL issues; see trivy-image-report.txt'
                    }
                }
            }
        }

        stage('Push to DockerHub') {
            steps {
                script {
                    withDockerRegistry(credentialsId: 'docker-creds', toolName: 'docker') {
                        sh "docker push ${DOCKER_IMAGE}:${DOCKER_TAG}"
                        sh "docker push ${DOCKER_IMAGE}:latest"
                    }
                }
            }
        }

        stage('Deploy to EC2') {
            steps {
                sshagent(['ec2-ssh-key']) {
                    // accept-new trusts the host key on first connect and
                    // refuses a changed key afterwards. For a long-lived
                    // host, pin the key in the agent's known_hosts instead.
                    sh """
                        ssh -o StrictHostKeyChecking=accept-new ${params.EC2_USER}@${params.EC2_HOST} '
                            docker pull ${DOCKER_IMAGE}:${DOCKER_TAG} &&
                            docker rm -f foodfleet || true &&
                            docker run -d --name foodfleet --restart unless-stopped -p 3000:3000 ${DOCKER_IMAGE}:${DOCKER_TAG}
                        '
                    """
                }
            }
        }

        stage('Post-Deploy Health Check') {
            steps {
                sh """
                    for i in 1 2 3 4 5 6; do
                      if curl -fsS http://${params.EC2_HOST}:3000/health; then
                        echo 'Health check passed.'
                        exit 0
                      fi
                      echo "Waiting for app... attempt \$i"
                      sleep 10
                    done
                    echo 'Health check failed after 6 attempts.'
                    exit 1
                """
            }
        }
    }

    post {
        always {
            echo "Pipeline execution finished."
        }
        success {
            echo "FoodFleet deployed successfully: http://${params.EC2_HOST}:3000"
        }
        failure {
            echo 'Pipeline failed. Check the failing stage and the archived Trivy reports.'
        }
    }
}
