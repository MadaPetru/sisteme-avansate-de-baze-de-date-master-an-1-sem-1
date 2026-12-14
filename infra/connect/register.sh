#!/bin/sh
set -eu

CONNECT="http://kafka-connect:8083"

echo "Aștept Kafka Connect..."
i=0
until curl -sf "$CONNECT/" >/dev/null; do
  i=$((i + 1))
  if [ "$i" -gt 60 ]; then
    echo "Connect nu a răspuns la timp"
    exit 1
  fi
  sleep 3
done

post_connector() {
  file="$1"
  name="$2"
  code=$(curl -s -o /tmp/connect_out -w "%{http_code}" -X POST \
    -H "Content-Type: application/json" \
    --data-binary @"$file" \
    "$CONNECT/connectors" || true)
  if [ "$code" = "201" ] || [ "$code" = "200" ]; then
    echo "Creat $name ($code)"
  elif [ "$code" = "409" ]; then
    echo "Conectorul $name există deja."
  else
    echo "Eroare $name HTTP $code"
    cat /tmp/connect_out
    echo
    exit 1
  fi
}

post_connector "/connectors/mysql-source.json" "zilnic-mysql-source"
post_connector "/connectors/mongo-sink.json" "zilnic-mongo-sink"

echo "Conectori:"
curl -s "$CONNECT/connectors"
echo
