# Rename to Dockerfile and adapt to the approved application.
# Example for a packaged Quarkus JVM application.
FROM eclipse-temurin:21-jre
WORKDIR /work
COPY target/quarkus-app/lib/ /work/lib/
COPY target/quarkus-app/*.jar /work/
COPY target/quarkus-app/app/ /work/app/
COPY target/quarkus-app/quarkus/ /work/quarkus/
EXPOSE 8080
USER 1001
ENTRYPOINT ["java","-jar","/work/quarkus-run.jar"]

