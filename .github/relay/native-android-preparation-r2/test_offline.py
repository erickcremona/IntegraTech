"""Only synthetic local archive/parser fixtures. No network / Docker / SDK / APK."""
import hashlib, tempfile, unittest,zipfile
from pathlib import Path
from extract_locked import load_lock, inventory, extract_verified, digest, tree_manifest
from apt_lock import release_index_hashes, stanzas

class StaticFixtures(unittest.TestCase):
    def test_real_lock_bytes_and_source_selection(self):
        rows=load_lock()
        self.assertEqual(len(rows),7)
        self.assertEqual(sum(r['id']!='jdk' for r in rows),6)
        self.assertTrue(all(len(r['observed_sha256'])==64 for r in rows))
        base=next(x for x in rows if x['id']=='platforms;android-35')
        self.assertEqual(base['revision'],'2.0.0')
        self.assertEqual(base['url'].split('/')[-1],'platform-35_r02.zip')
    def test_safe_zip_exact_hash(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t);z=root/'x.zip'
            with zipfile.ZipFile(z,'w') as a:a.writestr('platform-tools/adb',b'fictional')
            self.assertEqual(extract_verified(z,root/'out','platform-tools','zip',digest(z),z.stat().st_size),9)
            self.assertEqual((root/'out'/'adb').read_bytes(),b'fictional')
            self.assertEqual(tree_manifest(root/'out')[0]['sha256'],hashlib.sha256(b'fictional').hexdigest())
            with self.assertRaises(ValueError):extract_verified(z,root/'bad','platform-tools','zip','0'*64,z.stat().st_size)
            self.assertFalse((root/'bad').exists())
    def test_reject_traversal_wrong_root_duplicate_parent_and_external_link(self):
        for names in [('platform-tools/../escape',),('other/file',),('platform-tools/a','platform-tools/a/b')]:
            with tempfile.TemporaryDirectory() as t:
                z=Path(t)/'x.zip'
                with zipfile.ZipFile(z,'w') as a:
                    for n in names:a.writestr(n,b'x')
                with self.assertRaises(ValueError):inventory(z,'platform-tools','zip')
        with tempfile.TemporaryDirectory() as t:
            z=Path(t)/'x.zip';link=zipfile.ZipInfo('platform-tools/link');link.create_system=3;link.external_attr=0o120777<<16
            with zipfile.ZipFile(z,'w') as a:a.writestr(link,'../../outside')
            with self.assertRaises(ValueError):inventory(z,'platform-tools','zip')
    def test_signed_release_parser_exact_field_only(self):
        sha='a'*64; index='main/binary-amd64/Packages'
        r='SHA1:\n '+sha+' 123 '+index+'\nSHA256:\n '+sha+' 123 '+index+'\n'
        self.assertEqual(release_index_hashes(r),{index:(sha,123)})
        with self.assertRaises(ValueError):release_index_hashes(r+' '+sha+' 123 '+index+'\n')
        self.assertEqual(stanzas('Package: fixture\nVersion: 1\nArchitecture: amd64\nSHA256: '+sha+'\n')[0]['SHA256'],sha)
        with self.assertRaises(ValueError):stanzas('Package: a\nPackage: b\n')
if __name__=='__main__':unittest.main()
