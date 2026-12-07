#!/bin/bash
# Lance toutes les expériences, 3 en parallèle (instances 1, 2, 3). Journal : exp/journal.txt
cd "$(dirname "$0")"
jobs_list=()
for f in exp/e*_cal.json; do id=$(basename $f _cal.json); for p in tcp quic; do jobs_list+=("$id $p"); done; done
run_one() { inst=$1; id=$2; p=$3
  [ -f exp/${id}_${p}.json ] && return
  python3 banc.py $inst $p exp/${id}_trace.json exp/${id}_cal.json exp/${id}_${p}.json >>exp/log_${inst}.txt 2>&1
  echo "$(date +%T) fini $id $p" >> exp/journal.txt; }
i=0
for job in "${jobs_list[@]}"; do
  inst=$(( i % 3 + 1 )); set -- $job
  run_one $inst $1 $2 &
  pids[$inst]=$!
  i=$((i+1))
  if (( i % 3 == 0 )); then wait; fi
done
wait
echo "$(date +%T) TOUT FINI" >> exp/journal.txt
