/**
 * Suite de pruebas de regresión P1 - CI/CD, SRI y Bugs Funcionales
 * Verifica:
 *  9. Eliminación de `|| true` en npm audit y exit code 1 + cobertura de turnero.html en audit-cdn-sri.js
 * 10. Ejecución de toda la suite (`node --test tests/*.test.js`) en seguridad.yml y pr-ci.yml
 * 11. Gate `needs:` + versión fijada de firebase-tools + firestore:indexes en firebase-deploy.yml
 * 12. Bugs en Recepción (borrado de disponibilidad en reprogramar/emergencia, imports y mostrarToast)
 *     e Interconsultas (lectura de colega desde medicos_publicos en vez de usuarios/{uid})
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');

test('Regresión P1 - CI/CD, SRI y Bugs Funcionales (Recepción e Interconsultas)', async (t) => {
    await t.test('1. Punto 9: seguridad.yml y pr-ci.yml no ignoran npm audit; audit-cdn-sri.js incluye turnero.html y devuelve exit 1', () => {
        const segYml = fs.readFileSync(path.join(ROOT, '.github/workflows/seguridad.yml'), 'utf8');
        const prYml = fs.readFileSync(path.join(ROOT, '.github/workflows/pr-ci.yml'), 'utf8');
        const sriScript = fs.readFileSync(path.join(ROOT, 'tools/audit-cdn-sri.js'), 'utf8');

        assert.doesNotMatch(segYml, /npm audit[^\n]*\|\|\s*true/, 'seguridad.yml no debe silenciar npm audit con || true');
        assert.doesNotMatch(prYml, /npm audit[^\n]*\|\|\s*true/, 'pr-ci.yml no debe silenciar npm audit con || true');
        assert.match(segYml, /npm audit --audit-level=high/, 'seguridad.yml debe ejecutar npm audit --audit-level=high');
        assert.match(prYml, /npm audit --audit-level=high/, 'pr-ci.yml debe ejecutar npm audit --audit-level=high');

        assert.match(sriScript, /'turnero\.html'/, 'tools/audit-cdn-sri.js debe auditar turnero.html');
        assert.match(sriScript, /process\.exit\(1\)/, 'tools/audit-cdn-sri.js debe salir con código 1 ante scripts sin SRI/crossorigin');

        // Ejecución real del script: hoy los HTML aún usan CDN sin SRI, por lo que debe fallar (status === 1) y mencionar turnero.html
        const res = spawnSync(process.execPath, [path.join(ROOT, 'tools/audit-cdn-sri.js')], {
            cwd: ROOT,
            encoding: 'utf8'
        });
        assert.strictEqual(res.status, 1, `audit-cdn-sri.js debe retornar código 1 cuando hay CDNs sin SRI (recibido: ${res.status})`);
        assert.match(res.stdout, /\[turnero\.html\]/, 'La salida de audit-cdn-sri.js debe incluir hallazgos de turnero.html');
    });

    await t.test('2. Punto 10: seguridad.yml y pr-ci.yml ejecutan toda la suite con node --test tests/*.test.js', () => {
        const segYml = fs.readFileSync(path.join(ROOT, '.github/workflows/seguridad.yml'), 'utf8');
        const prYml = fs.readFileSync(path.join(ROOT, '.github/workflows/pr-ci.yml'), 'utf8');

        assert.match(segYml, /node --test tests\/\*\.test\.js/, 'seguridad.yml debe correr node --test tests/*.test.js');
        assert.match(prYml, /node --test tests\/\*\.test\.js/, 'pr-ci.yml debe correr node --test tests/*.test.js');
    });

    await t.test('3. Punto 11: firebase-deploy.yml exige needs de seguridad/tests, fija firebase-tools y despliega firestore:indexes', () => {
        const deployYml = fs.readFileSync(path.join(ROOT, '.github/workflows/firebase-deploy.yml'), 'utf8');
        const segYml = fs.readFileSync(path.join(ROOT, '.github/workflows/seguridad.yml'), 'utf8');
        const rulesYml = fs.readFileSync(path.join(ROOT, '.github/workflows/test-rules.yml'), 'utf8');

        assert.match(segYml, /^\s*workflow_call:\s*$/m, 'seguridad.yml debe aceptar workflow_call para invocarse como gate');
        assert.match(rulesYml, /^\s*workflow_call:\s*$/m, 'test-rules.yml debe aceptar workflow_call para invocarse como gate');

        assert.match(deployYml, /uses:\s*\.\/\.github\/workflows\/seguridad\.yml/, 'firebase-deploy.yml debe invocar seguridad.yml');
        assert.match(deployYml, /uses:\s*\.\/\.github\/workflows\/test-rules\.yml/, 'firebase-deploy.yml debe invocar test-rules.yml');
        assert.match(deployYml, /needs:\s*\[seguridad,\s*test-rules\]/, 'El job deploy debe depender con needs de seguridad y test-rules');
        assert.match(deployYml, /npm install -g firebase-tools@[0-9]+\.[0-9]+\.[0-9]+/, 'firebase-tools debe instalarse con versión fija');
        assert.match(deployYml, /--only hosting,firestore:rules,firestore:indexes/, 'El deploy debe incluir firestore:indexes');
    });

    await t.test('4. Punto 12a: reprogramarTurnoRecepcion() y ejecutarAusenciaEmergencia() borran el slot en /disponibilidad/{slotId} en batch', () => {
        const src = fs.readFileSync(path.join(ROOT, 'js/recepcion.js'), 'utf8');

        const reprogMatch = src.match(/export async function reprogramarTurnoRecepcion\([\s\S]+?\n\}/);
        assert.ok(reprogMatch, 'Debe existir reprogramarTurnoRecepcion() en js/recepcion.js');
        assert.match(reprogMatch[0], /writeBatch\(db\)/, 'reprogramarTurnoRecepcion() debe usar writeBatch(db)');
        assert.match(
            reprogMatch[0],
            /batch\.delete\(doc\(db,\s*"disponibilidad",\s*slotId\)\)/,
            'reprogramarTurnoRecepcion() debe eliminar el slot de disponibilidad en el mismo batch'
        );

        const emergMatch = src.match(/export async function ejecutarAusenciaEmergencia\(\)\s*\{[\s\S]+?\n\}/);
        assert.ok(emergMatch, 'Debe existir ejecutarAusenciaEmergencia() en js/recepcion.js');
        assert.match(emergMatch[0], /writeBatch\(db\)/, 'ejecutarAusenciaEmergencia() debe usar writeBatch(db)');
        assert.match(
            emergMatch[0],
            /batch\.delete\(doc\(db,\s*"disponibilidad",\s*slotId\)\)/,
            'ejecutarAusenciaEmergencia() debe eliminar cada slot liberado de disponibilidad en el batch'
        );
    });

    await t.test('5. Punto 12b: js/recepcion.js importa esRolRecepcion/esRolAdministracion e invoca mostrarToast() con firma (mensaje, tipo)', () => {
        const src = fs.readFileSync(path.join(ROOT, 'js/recepcion.js'), 'utf8');

        const authImportMatch = src.match(/import\s*\{([\s\S]*?)\}\s*from\s*["']\.\/auth\.js["'];/);
        assert.ok(authImportMatch, 'js/recepcion.js debe importar desde ./auth.js');
        assert.match(authImportMatch[1], /\besRolRecepcion\b/, 'Debe importar esRolRecepcion explícitamente');
        assert.match(authImportMatch[1], /\besRolAdministracion\b/, 'Debe importar esRolAdministracion explícitamente');

        const llamarMatch = src.match(/export async function llamarPacienteRecepcion\([\s\S]+?\n\}/);
        assert.ok(llamarMatch, 'Debe existir llamarPacienteRecepcion() en js/recepcion.js');
        assert.doesNotMatch(
            llamarMatch[0],
            /mostrarToast\(\s*["']Llamado Emitido["']\s*,\s*`Se notificó/,
            'No debe pasar el texto del mensaje como segundo argumento (tipo CSS) a mostrarToast()'
        );
        assert.match(
            llamarMatch[0],
            /mostrarToast\(`[^`]+`,\s*["'](info|success|warning|error)["']\)/,
            'llamarPacienteRecepcion() debe invocar mostrarToast(mensaje, tipoValido)'
        );
    });

    await t.test('6. Punto 12c: obtenerDatosOficialesMedico() lee desde medicos_publicos en vez de consultar usuarios/{uid} de colegas', () => {
        const src = fs.readFileSync(path.join(ROOT, 'js/datos-interconsultas.js'), 'utf8');
        const fnMatch = src.match(/export async function obtenerDatosOficialesMedico\([\s\S]+?\n\}/);
        assert.ok(fnMatch, 'Debe existir obtenerDatosOficialesMedico() en js/datos-interconsultas.js');
        const body = fnMatch[0];

        assert.match(
            body,
            /getDoc\(doc\(db,\s*"medicos_publicos",\s*uid\)\)/,
            'Debe consultar primero doc(db, "medicos_publicos", uid)'
        );
        // Si existe fallback a usuarios/{uid}, debe estar estrictamente acotado al propio usuario en sesión
        if (body.includes('doc(db, "usuarios", uid)')) {
            assert.match(
                body,
                /auth\.currentUser\s*&&\s*auth\.currentUser\.uid\s*===\s*uid/,
                'El fallback a usuarios/{uid} solo puede ejecutarse para el propio usuario autenticado'
            );
        }
    });
});
