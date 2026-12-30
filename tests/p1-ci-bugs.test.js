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
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');

test('Regresión P1 - CI/CD, SRI y Bugs Funcionales (Recepción e Interconsultas)', async (t) => {
    await t.test('1. Punto 9: seguridad.yml y pr-ci.yml no ignoran npm audit; audit-cdn-sri.js cubre turnero.html, da exit 0 en el repo y exit 1 ante CDNs sin SRI', () => {
        const segYml = fs.readFileSync(path.join(ROOT, '.github/workflows/seguridad.yml'), 'utf8');
        const prYml = fs.readFileSync(path.join(ROOT, '.github/workflows/pr-ci.yml'), 'utf8');
        const sriScript = fs.readFileSync(path.join(ROOT, 'tools/audit-cdn-sri.js'), 'utf8');

        assert.doesNotMatch(segYml, /npm audit[^\n]*\|\|\s*true/, 'seguridad.yml no debe silenciar npm audit con || true');
        assert.doesNotMatch(prYml, /npm audit[^\n]*\|\|\s*true/, 'pr-ci.yml no debe silenciar npm audit con || true');
        assert.match(segYml, /npm audit --omit=dev --audit-level=high/, 'seguridad.yml debe bloquear sobre npm audit --omit=dev --audit-level=high');
        assert.match(prYml, /npm audit --omit=dev --audit-level=high/, 'pr-ci.yml debe bloquear sobre npm audit --omit=dev --audit-level=high');
        assert.match(segYml, /advisory-audit-report:/, 'seguridad.yml debe separar el reporte informativo de devDependencies y functions/');
        assert.match(segYml, /continue-on-error:\s*true/, 'Los reportes informativos en seguridad.yml deben usar continue-on-error: true');
        assert.match(prYml, /continue-on-error:\s*true/, 'El reporte informativo completo en pr-ci.yml debe usar continue-on-error: true');
        assert.match(segYml, /functions\/ no se despliega en Plan Spark actual/, 'seguridad.yml debe documentar por qué el audit de functions/ es informativo');

        assert.match(sriScript, /'turnero\.html'/, 'tools/audit-cdn-sri.js debe auditar turnero.html');
        assert.match(sriScript, /process\.exit\(1\)/, 'tools/audit-cdn-sri.js debe salir con código 1 ante scripts sin SRI/crossorigin');

        // A) Ejecución real sobre el repo: con Tailwind compilado, SheetJS/QRCode en vendor y EmailJS con SRI debe devolver 0
        const resOk = spawnSync(process.execPath, [path.join(ROOT, 'tools/audit-cdn-sri.js')], {
            cwd: ROOT,
            encoding: 'utf8'
        });
        assert.strictEqual(resOk.status, 0, `audit-cdn-sri.js debe retornar código 0 en el repo endurecido (recibido: ${resOk.status})\n${resOk.stdout}\n${resOk.stderr}`);
        assert.match(resOk.stdout, /Dependencias SIN SRI o CrossOrigin: 0/);

        // B) Ejecución sobre fixture temporal con CDN sin SRI en turnero.html: debe devolver código 1
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sri-test-'));
        try {
            fs.writeFileSync(path.join(tmpDir, 'index.html'), '<html></html>');
            fs.writeFileSync(path.join(tmpDir, 'panel.html'), '<html></html>');
            fs.writeFileSync(path.join(tmpDir, 'turnero.html'), '<html><script src="https://cdn.example.com/lib.js"></script></html>');

            const resFail = spawnSync(process.execPath, [path.join(ROOT, 'tools/audit-cdn-sri.js')], {
                cwd: tmpDir,
                encoding: 'utf8'
            });
            assert.strictEqual(resFail.status, 1, `audit-cdn-sri.js debe retornar código 1 ante CDN sin SRI (recibido: ${resFail.status})`);
            assert.match(resFail.stdout, /\[turnero\.html\]/, 'Debe detectar y reportar el CDN inseguro en turnero.html');
        } finally {
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }

        // C) Verificar artefactos estáticos y vendor locales
        assert.ok(fs.existsSync(path.join(ROOT, 'css/tailwind.min.css')), 'Debe existir css/tailwind.min.css compilado');
        assert.ok(fs.existsSync(path.join(ROOT, 'vendor/xlsx.full.min.js')), 'Debe existir vendor/xlsx.full.min.js');
        assert.ok(fs.existsSync(path.join(ROOT, 'vendor/qrcode.min.js')), 'Debe existir vendor/qrcode.min.js');
        for (const htmlFile of ['index.html', 'panel.html', 'turnero.html']) {
            const html = fs.readFileSync(path.join(ROOT, htmlFile), 'utf8');
            assert.doesNotMatch(html, /cdn\.tailwindcss\.com/, `${htmlFile} no debe cargar Tailwind Play CDN`);
            assert.match(html, /href="css\/tailwind\.min\.css"/, `${htmlFile} debe enlazar css/tailwind.min.css`);
        }
        const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
        assert.doesNotMatch(indexHtml, /document\.write/, 'index.html no debe usar document.write para fallback QR');
        assert.doesNotMatch(indexHtml, /cdnjs\.cloudflare\.com/, 'index.html no debe depender de cdnjs.cloudflare.com');
        const panelHtml = fs.readFileSync(path.join(ROOT, 'panel.html'), 'utf8');
        assert.doesNotMatch(panelHtml, /cdn\.sheetjs\.com/, 'panel.html no debe cargar xlsx-latest desde CDN');
        assert.match(panelHtml, /src="vendor\/xlsx\.full\.min\.js"/, 'panel.html debe cargar vendor/xlsx.full.min.js');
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
