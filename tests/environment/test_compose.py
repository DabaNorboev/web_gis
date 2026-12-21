"""Compose/config regressions in a clean directory; no daemon or working volumes."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]


class ComposeConfigurationTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        shutil.copyfile(ROOT / 'docker-compose.yml', self.root / 'docker-compose.yml')
        shutil.copytree(ROOT / 'docker', self.root / 'docker')
        (self.root / '.env').write_text('DB_DATABASE=fixture\nDB_USERNAME=fixture\nDB_PASSWORD=fixture\n')
        self.env = {key: os.environ[key] for key in ('PATH', 'HOME') if key in os.environ}

    def config(self, variables=None, compose_file='docker-compose.yml', overlay=None):
        extra = ['-f', str(self.root / overlay)] if overlay else []
        return subprocess.run(['docker', 'compose', '--project-name', 'placelens-config-test',
                               '--project-directory', str(self.root), '-f', str(self.root / compose_file),
                               *extra, 'config', '--format', 'json'],
                              env=self.env | (variables or {}), capture_output=True, text=True)

    def assert_no_host_path_creation(self, mount):
        # Compose 2.38 omits false in JSON; newer Compose omits true instead.
        # Compare with explicit controls from this CLI, never assume an absent
        # create_host_path means false. Both controls must remain distinguishable.
        policies = []
        for create in (False, True):
            probe = {'services': {'probe': {'image': 'synthetic', 'volumes': [{
                'type': 'bind', 'source': str(self.root / 'missing-probe'),
                'target': '/fixture', 'bind': {'create_host_path': create},
            }]}}}
            (self.root / 'bind-policy.json').write_text(json.dumps(probe))
            result = self.config(compose_file='bind-policy.json')
            self.assertEqual(result.returncode, 0, result.stderr)
            policies.append(json.loads(result.stdout)['services']['probe']['volumes'][0]['bind'])
        self.assertNotEqual(policies[0], policies[1])
        self.assertEqual(mount['bind'], policies[0], mount['target'])

    def php_start(self, variables):
        # Stub only the final server exec; run the actual startup validation.
        stub = self.root / 'docker-php-entrypoint'
        stub.write_text('#!/bin/sh\necho "$@"\n')
        stub.chmod(0o755)
        return subprocess.run(['sh', str(self.root / 'docker/php/start.sh')],
                              env=self.env | {'PATH': str(self.root) + ':' + self.env['PATH']} | variables,
                              capture_output=True, text=True)

    def variables(self):
        return {'SATELLITE_RUNTIME_DIR': str(self.root / 'runtime'),
                'SATELLITE_DELIVERY_DIR': str(self.root / 'delivery'),
                'SATELLITE_RUNTIME_SHA256': 'a' * 64, 'SATELLITE_DELIVERY_SHA256': 'b' * 64}

    def test_clean_checkout_without_ignored_data(self):
        result = self.config()
        self.assertEqual(result.returncode, 0, result.stderr)
        config = json.loads(result.stdout)
        self.assertEqual(set(config['services']), {'nginx', 'php', 'node', 'db'})
        php = config['services']['php']
        self.assertTrue(all(not value for key, value in php['environment'].items() if key.startswith('SATELLITE_')))
        self.assertEqual(self.php_start(php['environment']).returncode, 0)
        for mount in php['volumes'][1:]:
            self.assertEqual(mount['source'], str(self.root / 'docker/satellite-disabled'))
            self.assertTrue(Path(mount['source']).is_dir())
            self.assertTrue(mount['read_only'])
            self.assert_no_host_path_creation(mount)
        self.assertEqual(config['services']['nginx']['depends_on']['php']['condition'], 'service_healthy')
        self.assertTrue(config['services']['nginx']['depends_on']['php']['restart'])
        self.assertFalse((self.root / 'data').exists())
        self.assertEqual(config['services']['node']['environment']['FRONTEND_ASSETS_MODE'], 'dev')
        self.assertEqual(config['services']['nginx']['depends_on']['node']['condition'], 'service_healthy')

    def test_local_publications_share_the_hourly_schedule_and_keep_code_read_only(self):
        result = self.config(overlay='docker/compose.publications-local.yml')
        self.assertEqual(result.returncode, 0, result.stderr)
        services = json.loads(result.stdout)['services']
        scheduler = services['air-scheduler']
        self.assertEqual(scheduler['command'], ['php', 'artisan', 'schedule:work'])
        self.assertEqual(scheduler['restart'], 'unless-stopped')
        self.assertEqual(scheduler['depends_on']['db']['condition'], 'service_healthy')
        mounts = {mount['target']: mount for mount in scheduler['volumes']}
        root = '/var/www/html'
        self.assertTrue(mounts[root]['read_only'])
        for path in ('data/air', 'storage'):
            mount = mounts[f'{root}/{path}']
            self.assertEqual(mount['source'], str(self.root / path))
            self.assertFalse(mount.get('read_only', False))
        for service in (scheduler, services['php']):
            env = service['environment']
            self.assertEqual(env['PLACELENS_POSTGRES_PUBLICATIONS'], 'true')
            self.assertEqual(env['AIR_SCHEDULE_ENABLED'], 'true')
            self.assertEqual(env['AIR_SCHEDULE_CRON'], '20 * * * *')
            self.assertEqual(env['AIR_WINDOW_TIMEZONE'], 'Asia/Krasnoyarsk')
            self.assertEqual(env['AIR_WINDOW_HOURS'], '168')
        ids = scheduler['environment']['AIR_STATION_IDS']
        self.assertEqual(ids, services['php']['environment']['AIR_STATION_IDS'])
        self.assertEqual(len(set(ids.split(','))), 16)

    def test_fpm_profile_is_explicit_and_preserves_startup_checks(self):
        for profile, expected in [(None, 'php-fpm'), ('parallel', 'php-fpm -y /var/www/html/docker/php/parallel.conf')]:
            result = self.config({'PHP_FPM_PROFILE': profile} if profile else {})
            self.assertEqual(result.returncode, 0, result.stderr)
            env = json.loads(result.stdout)['services']['php']['environment']
            self.assertEqual(env['PHP_FPM_PROFILE'], profile or 'default')
            start = self.php_start(env)
            self.assertEqual(start.returncode, 0, start.stderr)
            self.assertEqual(start.stdout.strip(), expected)
        self.assertNotEqual(self.php_start({'PHP_FPM_PROFILE': 'unknown'}).returncode, 0)
        incomplete = self.php_start({'PHP_FPM_PROFILE': 'parallel', 'SATELLITE_RUNTIME': '/fixture'})
        self.assertIn('Satellite activation requires', incomplete.stderr)
        self.assertNotEqual(incomplete.returncode, 0)

    def test_partial_activation_rejected_at_start(self):
        variables = self.variables()
        for key in variables:
            with self.subTest(missing=key):
                result = self.config({k: v for k, v in variables.items() if k != key})
                self.assertEqual(result.returncode, 0, result.stderr)
                result = self.php_start(json.loads(result.stdout)['services']['php']['environment'])
                self.assertNotEqual(result.returncode, 0)
                self.assertIn('Satellite activation requires', result.stderr)

    def test_explicit_read_only_paths_and_pins_without_directory_creation(self):
        variables = self.variables()
        result = self.config(variables)
        self.assertEqual(result.returncode, 0, result.stderr)
        php = json.loads(result.stdout)['services']['php']
        self.assertEqual(self.php_start(php['environment']).returncode, 0)
        for key in ('RUNTIME', 'DELIVERY'):
            target = '/satellite/' + key.lower()
            self.assertEqual(php['environment']['SATELLITE_' + key], target)
            self.assertEqual(php['environment']['SATELLITE_' + key + '_SHA256'], variables['SATELLITE_' + key + '_SHA256'])
            mount = next(v for v in php['volumes'] if v['target'] == target)
            self.assertEqual(mount['source'], variables['SATELLITE_' + key + '_DIR'])
            self.assertTrue(mount['read_only'])
            self.assert_no_host_path_creation(mount)
            self.assertFalse(Path(mount['source']).exists())

    def test_satellite_mount_checks_reject_automatic_directory_creation(self):
        path = self.root / 'docker-compose.yml'
        original = path.read_text()
        for target in ('/satellite/runtime', '/satellite/delivery'):
            before, separator, after = original.partition('target: ' + target)
            self.assertTrue(separator)
            self.assertIn('create_host_path: false', after)
            path.write_text(before + separator + after.replace('create_host_path: false',
                                                              'create_host_path: true', 1))
            for check in (self.test_clean_checkout_without_ignored_data,
                          self.test_explicit_read_only_paths_and_pins_without_directory_creation):
                with self.subTest(target=target, check=check.__name__):
                    with self.assertRaisesRegex(AssertionError, target):
                        check()

    def test_invalid_pin_and_mode_rejected(self):
        php = json.loads(self.config(self.variables()).stdout)['services']['php']['environment']
        php['SATELLITE_RUNTIME_SHA256'] = 'untrusted'
        self.assertIn('trusted lowercase SHA-256', self.php_start(php).stderr)
        self.assertNotEqual(self.php_start({'FRONTEND_ASSETS_MODE': 'typo'}).returncode, 0)

    def test_node_rejects_invalid_mode_and_missing_build_without_rebuilding(self):
        for mode, message in [('typo', 'FRONTEND_ASSETS_MODE'), ('build', 'requires public/build/manifest.json')]:
            with self.subTest(mode=mode):
                result = subprocess.run(['sh', str(self.root / 'docker/node/start.sh')],
                                        cwd=self.root, env=self.env | {'FRONTEND_ASSETS_MODE': mode},
                                        capture_output=True, text=True)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(message, result.stderr)
                self.assertFalse((self.root / 'public/build').exists())

    def test_persisted_modes_survive_ordinary_config(self):
        for mode in ('dev', 'build'):
            with self.subTest(mode=mode):
                with (self.root / '.env').open('a') as f:
                    f.write(f'FRONTEND_ASSETS_MODE={mode}\n')
                for _ in range(2):
                    config = json.loads(self.config().stdout)
                    for service in ('php', 'node'):
                        self.assertEqual(config['services'][service]['environment']['FRONTEND_ASSETS_MODE'], mode)
                self.assertEqual(config['services']['node']['command'], ['sh', 'docker/node/start.sh'])


if __name__ == '__main__':
    unittest.main()
