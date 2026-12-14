FROM quay.io/debezium/connect:2.7.3.Final

USER root
RUN mkdir -p /kafka/connect/mongodb-sink && \
    curl -fsSL -o /kafka/connect/mongodb-sink/mongo-kafka-connect-all.jar \
      "https://repo1.maven.org/maven2/org/mongodb/kafka/mongo-kafka-connect/1.13.1/mongo-kafka-connect-1.13.1-all.jar"
USER kafka
