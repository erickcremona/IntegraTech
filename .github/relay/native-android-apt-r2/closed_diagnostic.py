"""Proposal-only closed classifier on synthetic/locally captured build text.
The result is a diagnostic hint, never proof of cause or test success.
No I/O, network, process execution or raw logging.
"""
import re
MAX=256*1024
MARKERS=('verify_debs','offline_apt_simulation','offline_apt_install','dpkg_audit','seed_inventory','final_inventory')
# Require exact marker in a plain BuildKit line or unprefixed stdout; do not
# match the Dockerfile RUN command itself, shell tracing, or arbitrary suffix.
PREFIX=rb'(?:#[0-9]{1,4} [0-9]{1,6}(?:\.[0-9]{1,6})? )?'
MARKER=re.compile(rb'^'+PREFIX+rb'R2_PREP_STAGE:([a-z_]{1,40})$')
PATTERNS={
 'predependency': rb'(?im)^(?:#[0-9]+ [0-9.]+ )?dpkg: (?:regarding .* containing .*:|pre-dependency problem.*)|pre-dependency problem - not installing',
 'dependency_resolution':rb'(?im)^(?:#[0-9]+ [0-9.]+ )?(?:E: Unable to correct problems, you have held broken packages\.|E: Unmet dependencies\.|dpkg: dependency problems prevent configuration)',
 'maintainer_script':rb'(?im)subprocess installed .* (?:pre-installation|post-installation|pre-removal|post-removal) script returned error exit status [0-9]+',
 'disk_exhaustion':rb'(?im)no space left on device',
 'docker_daemon':rb'(?im)cannot connect to the docker daemon',
 'base_resolution':rb'(?im)(?:failed to resolve source metadata|failed to resolve image config)',
 'checksum':rb'(?im)sha256sum: WARNING: [0-9]+ computed checksum(?:s)? did NOT match',
}
def classify(stdout,stderr,exit_code):
    if type(stdout) is not bytes or type(stderr) is not bytes or type(exit_code) is not int:
        raise ValueError('diagnostic_input_type')
    if len(stdout)+len(stderr)>MAX:
        return {'diagnostic':'capture_limit','marker':'unknown','exit_category':'not_observed'}
    # BuildKit should emit ordered markers in one stream. If markers in both,
    # or regressions/duplicates, do not claim an ordered stage.
    ordered=[]
    invalid=False
    for stream in (stdout,stderr):
        m=[]
        for line in stream.splitlines():
            match=MARKER.fullmatch(line)
            if match:
                name=match.group(1).decode('ascii')
                if name not in MARKERS: invalid=True
                else:m.append(name)
        if m:ordered.append(m)
    marker='unknown'
    if not invalid and len(ordered)==1 and ordered[0]==list(MARKERS[:len(ordered[0])]):
        marker=ordered[0][-1]
    # Match on bounded completed process only; an exact marker remains a
    # phase observation, not a verified exit status of that phase.
    categories=sorted(k for k,p in PATTERNS.items() if re.search(p,stdout) or re.search(p,stderr))
    return {'diagnostic':('no_failure' if exit_code==0 else 'hints_only'),
            'marker':marker,'exit_category':'zero' if exit_code==0 else 'nonzero',
            'hints':categories if exit_code!=0 else []}
