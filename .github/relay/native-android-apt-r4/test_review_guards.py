"""Synthetic files/flags only, no installed package or Docker operations."""
import hashlib,tempfile,unittest,shutil,json
from pathlib import Path
import controller as c
class Review(unittest.TestCase):
    def test_create_uncertainty(self):
        class Fake:
            uncertain=False
            containers=[]
            def docker(self,args):return 'malformed-id'
        h=Fake()
        with self.assertRaises(ValueError):c.Host.create(h,[])
        self.assertTrue(h.uncertain);self.assertEqual(h.containers,[])
        class Failed(Fake):
            uncertain=False
            def docker(self,args):raise ValueError('command_failed')
        h=Failed()
        with self.assertRaises(ValueError):c.Host.create(h,[])
        self.assertTrue(h.uncertain)
    def test_lock_input_bindings(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t);key=root/'key';base=root/'base';key.write_bytes(b'fictional-key');base.write_bytes(b'fictional-base')
            lock={'seeds_sha256':c.digest(c.HERE/'apt-seeds.txt'),'keyring_sha256':c.digest(key),'base_packages_sha256':c.digest(base)}
            c.verify_lock_bindings(lock,key,base)
            for k in lock:
                bad={**lock,k:'0'*64}
                with self.assertRaises(ValueError):c.verify_lock_bindings(bad,key,base)
    def test_context_digest_mutation(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t);(root/'debs').mkdir();deb=root/'debs'/'fixture.deb';deb.write_bytes(b'fictional')
            # Set the positive-control mode explicitly: umask 077 otherwise
            # creates 0600 already, so chmod(0600) is not a mutation.
            deb.chmod(0o644);self.assertEqual(deb.stat().st_mode&0o777,0o644)
            sha=c.digest(deb);lock={'packages':[{'name':'fixture.deb','sha256':sha,'bytes':9}]}
            (root/'debs.sha256').write_text(sha+'  fixture.deb\n')
            for n in ('apt-seeds.txt','install-locked.sh','verify-simulation.awk','prep-guards.sh'):shutil.copyfile(c.HERE/n,root/n)
            shutil.copyfile(c.HERE/'Dockerfile.runtime',root/'Dockerfile')
            first=c.verify_context(root,lock);self.assertRegex(first,r'^[a-f0-9]{64}$')
            self.assertEqual(c.verify_context(root,lock),first)
            deb.chmod(0o600)
            self.assertNotEqual(c.verify_context(root,lock),first)
            # no silent repair of changed permissions
            self.assertEqual(deb.stat().st_mode&0o777,0o600)
            deb.chmod(0o644);deb.write_bytes(b'different')
            with self.assertRaises(ValueError):c.verify_context(root,lock)
    def test_final_lock_actual_flags_and_roundtrip(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t)
            base={'schema':'p1b-r2-apt-checkpoint-v1'}
            c.write_json(root/'apt-checkpoint.json',base)
            c.write_json(root/'apt-lock.json',{})
            c.write_json(root/'base-inventory.json',[])
            c.checkpoint_manifest(root,('apt-lock.json','base-inventory.json','apt-checkpoint.json'))
            c.write_json(root/'installed-inventory.json',[{'package':'example','architecture':'all','version':'1'}])
            final={'schema':'p1b-r2-apt-runtime-lock-v1','source_sha':'a'*40,'nonce':'b'*32,
                   'base_descriptor':c.OCI,'base_image_id':'sha256:'+'c'*64,'image_id':'sha256:'+'d'*64,
                   'apt_checkpoint_sha256':c.digest(root/'apt-checkpoint.json'),'apt_lock_sha256':c.digest(root/'apt-lock.json'),
                   'installed_inventory_sha256':c.digest(root/'installed-inventory.json'),'build_context_sha256':'e'*64,
                   'qualification':'not_established','gate_effect':'none','apk':'not_built','emulator':'not_run'}
            c.write_json(root/'final-lock.json',final)
            sha=c.digest(root/'final-lock.json')
            self.assertEqual(c.verify_runtime_result(root,final,sha,True,True,final['image_id'],final['build_context_sha256']),sha)
            for flags in ((False,True),(True,False)):
                with self.assertRaises(ValueError):c.verify_runtime_result(root,final,sha,*flags,final['image_id'],final['build_context_sha256'])
            for args in ((final,'0'*64,True,True,final['image_id'],final['build_context_sha256']),(final,sha,True,True,'sha256:'+'f'*64,final['build_context_sha256']),(final,sha,True,True,final['image_id'],'0'*64)):
                with self.assertRaises(ValueError):c.verify_runtime_result(root,*args)
            (root/'final-lock.json').write_text('{')
            with self.assertRaises((ValueError, json.JSONDecodeError)):c.verify_runtime_result(root,final,sha,True,True,final['image_id'],final['build_context_sha256'])
            (root/'final-lock.json').write_text(json.dumps({**final,'extra':True}))
            with self.assertRaises(ValueError):c.verify_runtime_result(root,final,c.digest(root/'final-lock.json'),True,True,final['image_id'],final['build_context_sha256'])
            c.write_json(root/'final-lock.json',final);(root/'installed-inventory.json').write_text('[]')
            with self.assertRaises(ValueError):c.verify_runtime_result(root,final,c.digest(root/'final-lock.json'),True,True,final['image_id'],final['build_context_sha256'])
if __name__=='__main__':unittest.main()
