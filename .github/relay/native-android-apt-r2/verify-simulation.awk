# ARGV[1] exact expected package, version, architecture TSV; ARGV[2] apt -s
BEGIN { FS="\t"; bad=0; n=0 }
NR==FNR {
  if (NF!=3 || $1 in version) {bad=1;next}
  version[$1]=$2; arch[$1]=$3;n++;next
}
/^(Remv|Purg) / {bad=1;next}
/^(Inst|Conf) / {
  line=$0; kind=substr(line,1,4); sub(/^[A-Za-z]+ /,"",line)
  pkg=line;sub(/ .*/,"",pkg)
  if (pkg ~ /:amd64$/) sub(/:amd64$/,"",pkg)
  if (!(pkg in version)) {bad=1;next}
  sub(/^[^ ]+ /,"",line)
  # Inst optional [old version], then (new version ... [arch])
  if (kind=="Inst") sub(/^\[[^][]+\] /,"",line)
  if (line !~ /^\([^ ()]+ local-deb \[(amd64|all)\]\)$/) {bad=1;next}
  ver=line;sub(/^\(/,"",ver);sub(/ .*/,"",ver)
  actual_arch=line;sub(/^.*\[/,"",actual_arch);sub(/\]\)$/,"",actual_arch)
  if (ver!=version[pkg] || actual_arch!=arch[pkg]) {bad=1;next}
  if (kind=="Inst") {if (inst[pkg]++)bad=1}
  else {if (conf[pkg]++ || inst[pkg]!=1)bad=1}
}
END {for (p in version)if(inst[p]!=1||conf[p]!=1)bad=1;exit (bad||n==0)}
