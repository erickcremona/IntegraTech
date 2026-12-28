#!/usr/bin/env bash
# Pure closed diagnostic functions; source in trusted build recipe only.
# No network/process installs. No raw log output in the closed result.
emit_result() {
 local phase=$1 result=$2
 case "$phase" in simulation|install) ;; *) return 2;; esac
 case "$result" in command_zero|command_nonzero|log_stat_error|log_limit|log_within_limit|sandbox_warning|sandbox_clean|sandbox_check_error|simulation_parser_pass|simulation_parser_fail|archive_fetch_unavailable|dpkg_failure|maintainer_failure|disk_exhaustion|dependency_failure) ;; *) return 2;; esac
 printf 'R2_PREP_RESULT:%s:%s\n' "$phase" "$result"
}
closed_log_hints() {
 local phase=$1 path=$2
 # Classification only, not authoritative cause. A match is never a success.
 if grep -Eiq 'Unable to fetch some archives|Archives are not available|Unable to correct missing packages' "$path"; then emit_result "$phase" archive_fetch_unavailable; fi
 if grep -Eiq 'dpkg: error|Sub-process /usr/bin/dpkg returned an error code' "$path"; then emit_result "$phase" dpkg_failure; fi
 if grep -Eiq 'subprocess installed .* (pre-installation|post-installation|pre-removal|post-removal) script returned error exit status' "$path"; then emit_result "$phase" maintainer_failure; fi
 if grep -Eiq 'No space left on device' "$path"; then emit_result "$phase" disk_exhaustion; fi
 if grep -Eiq 'pre-dependency problem|dependency problems prevent configuration|unmet dependencies|held broken packages' "$path"; then emit_result "$phase" dependency_failure; fi
}
check_apt_result() {
 local phase=$1 code=$2 path=$3 size rc
 case "$phase" in simulation|install) ;; *) return 2;; esac
 [[ "$code" =~ ^(0|[1-9][0-9]{0,2})$ && "$code" -le 255 ]] || return 2
 printf 'R2_PREP_EXIT:%s:%s\n' "$phase" "$code"
 if [[ "$code" == 0 ]]; then emit_result "$phase" command_zero; else emit_result "$phase" command_nonzero; fi
 if [[ ! -f "$path" || -L "$path" ]]; then emit_result "$phase" log_stat_error; return 2; fi
 if ! size=$(stat -c %s -- "$path" 2>/dev/null); then emit_result "$phase" log_stat_error; return 2; fi
 if [[ ! "$size" =~ ^[0-9]+$ ]]; then emit_result "$phase" log_stat_error; return 2; fi
 if [[ "$size" -gt 98304 ]]; then emit_result "$phase" log_limit; return 2; fi
 emit_result "$phase" log_within_limit
 # Explicitly distinguish 0=warning match, 1=clean, >1=grep error.
 # Do not rely on errexit with a standalone negated command.
 if grep -Eiq 'unsandboxed|sandbox.*(root|disabled)|as root|permission denied' "$path"; then
  emit_result "$phase" sandbox_warning; return 2
 else
  rc=$?
  if [[ "$rc" != 1 ]]; then emit_result "$phase" sandbox_check_error; return 2; fi
  emit_result "$phase" sandbox_clean
 fi
 if [[ "$code" != 0 ]]; then
  closed_log_hints "$phase" "$path"
  return 2
 fi
 return 0
}
