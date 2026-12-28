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
RESULT=re.compile(rb'^'+PREFIX+rb'R2_PREP_RESULT:(simulation|install):([a-z_]{1,40})$')
EXIT=re.compile(rb'^'+PREFIX+rb'R2_PREP_EXIT:(simulation|install):(0|[1-9][0-9]{0,2})$')
EVIDENCE_PREFIX=re.compile(rb'^'+PREFIX+rb'R2_PREP_(?:STAGE|RESULT|EXIT):')
RESULT_HINTS=('archive_fetch_unavailable','dpkg_failure','maintainer_failure','disk_exhaustion','dependency_failure')

def valid_results(records,marker):
    phases={}
    order=[]
    for phase,code in records:
        if phase not in phases:phases[phase]=[];order.append(phase)
        if order[-1]!=phase or code in phases[phase]:return False
        phases[phase].append(code)
    if order not in (['simulation'],['simulation','install']) or marker not in MARKERS[1:]:return False
    if marker in MARKERS[2:] and phases['simulation']!=['command_zero','log_within_limit','sandbox_clean','simulation_parser_pass']:return False
    if 'install' in phases and marker not in MARKERS[2:]:return False
    if marker in MARKERS[3:] and phases.get('install')!=['command_zero','log_within_limit','sandbox_clean']:return False
    for phase,codes in phases.items():
        if not codes or codes[0] not in ('command_zero','command_nonzero'):return False
        if len(codes)==1:continue
        if codes[1] in ('log_stat_error','log_limit'):
            if len(codes)!=2:return False
            continue
        if codes[1]!='log_within_limit':return False
        if len(codes)==2:continue
        if codes[2] in ('sandbox_warning','sandbox_check_error'):
            if len(codes)!=3:return False
            continue
        if codes[2]!='sandbox_clean':return False
        if codes[0]=='command_nonzero':
            if any(x not in RESULT_HINTS for x in codes[3:]):return False
        elif phase=='simulation':
            if len(codes)>4 or (len(codes)==4 and codes[3] not in ('simulation_parser_pass','simulation_parser_fail')):return False
        elif len(codes)!=3:return False
    return True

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
    # Recognize stage/result/exit lines once, in chronological stream order.
    # Two streams cannot establish a single order, so never combine them.
    ordered=[]
    malformed=False
    saw_result=False
    saw_exit=False
    for stream in (stdout,stderr):
        events=[]
        for line in stream.splitlines():
            m=MARKER.fullmatch(line)
            if m:
                events.append(('stage',m.group(1).decode('ascii'),None));continue
            m=RESULT.fullmatch(line)
            if m:
                saw_result=True;events.append(('result',m.group(1).decode('ascii'),m.group(2).decode('ascii')));continue
            m=EXIT.fullmatch(line)
            if m:
                saw_exit=True;events.append(('exit',m.group(1).decode('ascii'),int(m.group(2))));continue
            if EVIDENCE_PREFIX.match(line):
                malformed=True
                if b'R2_PREP_RESULT:' in line:saw_result=True
                if b'R2_PREP_EXIT:' in line:saw_exit=True
                events.append(('malformed',None,None))
        if events:ordered.append(events)
    marker='unknown'
    records=[]
    exits={}
    invalid=malformed or len(ordered)>1
    if not invalid and len(ordered)==1:
        markers=[]
        active=None
        active_names={'offline_apt_simulation':'simulation','offline_apt_install':'install'}
        for typ,name,value in ordered[0]:
            if typ=='stage':
                if len(markers)>=len(MARKERS) or name!=MARKERS[len(markers)]:
                    invalid=True;break
                markers.append(name);active=active_names.get(name)
                continue
            if typ not in ('exit','result') or active!=name:
                invalid=True;break
            if typ=='exit':
                if name in exits or not 0<=value<=255 or any(p==name for p,_ in records):
                    invalid=True;break
                exits[name]=value
                continue
            # Exit status is emitted before command_zero/nonzero. Both need
            # to agree; no later exit or cross-phase result can repair order.
            if name not in exits:
                invalid=True;break
            if not any(p==name for p,_ in records):
                if value!=('command_zero' if exits[name]==0 else 'command_nonzero'):
                    invalid=True;break
            records.append((name,value))
        if not invalid and markers:
            marker=markers[-1]
            if records or exits:
                if set(exits)!={p for p,_ in records} or not valid_results(records,marker):
                    invalid=True
        elif records or exits:
            invalid=True
    if invalid:marker='unknown'
    categories=sorted(k for k,p in PATTERNS.items() if re.search(p,stdout) or re.search(p,stderr))
    result={'diagnostic':('no_failure' if exit_code==0 else 'hints_only'),
            'marker':marker,'exit_category':'zero' if exit_code==0 else 'nonzero',
            'hints':categories if exit_code!=0 else []}
    if saw_result or saw_exit:
        if not invalid and marker!='unknown' and records:
            result['prep_results']=[{'phase':phase,'code':code} for phase,code in records]
            result['prep_exit_codes']=exits
        else:
            result['prep_results']='unknown';result['prep_exit_codes']='unknown'
    return result
