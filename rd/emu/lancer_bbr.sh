#!/bin/bash
cd "$(dirname "$0")"
ids=(e01 e03 e05 e07 e09 e11 e13 e15); i=0
for id in "${ids[@]}"; do
  inst=$(( i % 3 + 1 ))
  ( python3 banc.py $inst tcpbbr exp/${id}_trace.json exp/${id}_cal.json exp/${id}_tcpbbr_af.json 125 150 0.02 >>exp/log_bbr_${inst}.txt 2>&1; echo "$(date +%T) fini $id bbr" >> exp/journal_bbr.txt ) &
  i=$((i+1)); if (( i % 3 == 0 )); then wait; fi
done
wait; echo "$(date +%T) TOUT FINI" >> exp/journal_bbr.txt
