#!/bin/bash
# Crée le certificat de test du banc (jamais versionné).
cd "$(dirname "$0")"
openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem -days 365 \
  -subj "/CN=trigenys.test" -addext "subjectAltName=DNS:trigenys.test"
