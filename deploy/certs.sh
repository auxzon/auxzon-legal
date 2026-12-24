#!/bin/sh
# Makes the database's own certificate once, so the app can be sure that it talks to the right database.
set -eu; cd /certs; umask 077
[ -f done ] && exit 0
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 7300 -subj "/CN=Auxzon Legal database" -keyout /tmp/ca.key -out ca.crt 2>/dev/null
openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj "/CN=postgres" -keyout server.key -out /tmp/server.csr 2>/dev/null
echo "subjectAltName=DNS:postgres" > /tmp/ext
openssl x509 -req -in /tmp/server.csr -CA ca.crt -CAkey /tmp/ca.key -CAcreateserial -CAserial /tmp/serial -days 7300 -extfile /tmp/ext -out server.crt 2>/dev/null
rm -f /tmp/ca.key # nobody can make a second certificate that the app would trust
chown postgres:postgres server.key server.crt; chmod 755 .; chmod 644 ca.crt server.crt; touch done
