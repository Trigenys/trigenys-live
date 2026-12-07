#!/bin/bash
# Conditions « Cameroun -> CDN en Europe » : aller-retour 250 ms (125 ms par sens), 2 % de pertes aléatoires.
# Expériences de validation seulement (indices impairs). Sorties : exp/eXX_{proto}_af.json
cd "$(dirname "$0")"
ids="e01 e03 e05 e07 e09 e11 e13 e15"
list=(); for id in $ids; do for p in tcp quic; do list+=("$id $p"); done; done
i=0
for job in "${list[@]}"; do
  set -- $job; inst=$(( i % 3 + 1 ))
  ( [ -f exp/${1}_${2}_af.json ] || python3 banc.py $inst $2 exp/${1}_trace.json exp/${1}_cal.json exp/${1}_${2}_af.json 125 150 0.02 >>exp/log_af_${inst}.txt 2>&1; echo "$(date +%T) fini $1 $2" >> exp/journal_af.txt ) &
  i=$((i+1)); if (( i % 3 == 0 )); then wait; fi
done
wait; echo "$(date +%T) TOUT FINI" >> exp/journal_af.txt
