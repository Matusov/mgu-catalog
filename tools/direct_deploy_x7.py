#!/usr/bin/env python3
"""Direct Mac-to-X7 deployment planner. OFFLINE / DRY-RUN ONLY.

Safety: root helper is read-only today (no deploy write op), car SSH over
home Wi-Fi timed out Dec 23 and car was asleep Dec 24, so this tool
refuses --execute. It verifies artifact hash, scoped target, backup,
atomic/rollback/audit plan, and that catalog publish remains required.
No arbitrary shell, no writes to car.
"""
import argparse, hashlib, json, os, sys
ALLOWED = {
  "matusov_x7_ai": "/var/opt/matusov_x7_ai/current",
  "matusov-x7-ai-root": "/var/opt/matusov-x7-ai-root/current",
}
def sha256(path):
    h=hashlib.sha256()
    with open(path,'rb') as f:
        for chunk in iter(lambda:f.read(65536),b''): h.update(chunk)
    return h.hexdigest()
def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--id',required=True,choices=sorted(ALLOWED))
    ap.add_argument('--artifact',required=True)
    ap.add_argument('--version',required=True)
    ap.add_argument('--execute',action='store_true')
    a=ap.parse_args()
    if not os.path.isfile(a.artifact):
        print(json.dumps({'ok':False,'error':'artifact missing'})); return 2
    plan={
      'ok':True,'mode':'dry-run','id':a.id,'version':a.version,
      'artifact':a.artifact,'sha256':sha256(a.artifact),
      'target':ALLOWED[a.id],
      'steps':[
        'verify catalog already published same id/version/hash (always push catalog first)',
        'signed manifest HMAC-SHA256 with Mac-only key, expiry 10min, nonce',
        'helper deploy_install op (NOT IMPLEMENTED, read-only helper today) verifies signature/hash/allowlisted target',
        'backup current to /var/opt/<id>/backup-<version>-<ts>',
        'extract to staging dir on same filesystem, fsync, atomic rename current',
        'restart only that app/helper, health check version heartbeat 60s',
        'rollback atomic rename backup on health failure',
        'audit log Mac ~/.config/bmw-msg-relay/direct_deploy_audit.jsonl (no secrets)'],
      'blockers':['root helper has no signed deploy write op','car asleep / home Wi-Fi SSH timeout unverified','installed current symlink layout must be verified awake in car before enabling']}
    print(json.dumps(plan,indent=2))
    if a.execute:
        print('REFUSED: execute disabled until helper deploy op + awake car verification',file=sys.stderr)
        return 3
    return 0
if __name__=='__main__': sys.exit(main())
