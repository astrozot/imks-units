#!/bin/zsh
# The feasibility grid: 56 scenarios × 25 synthetic photos, 12 in parallel
# (about 3 min on an M-series Mac). Results in out/, table: node summarize.mjs
cd "${0:A:h}"
mkdir -p out
jobs_list=()
s=1
for lens in ultra main tele; do for sky in city suburb dark cloudy; do for hint in good poor nohead wrong; do
  jobs_list+=("$lens $sky $hint 25 $s"); s=$((s+1)); done; done; done
for sky in suburb dark; do for hint in good poor nohead wrong; do jobs_list+=("scope $sky $hint 25 $s"); s=$((s+1)); done; done
printf '%s\n' "${jobs_list[@]}" | xargs -P 12 -L 1 sh -c 'node study.mjs $0 $1 $2 $3 $4 2>/dev/null > out/$0-$1-$2.jsonl'
