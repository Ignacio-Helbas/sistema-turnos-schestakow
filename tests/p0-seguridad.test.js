/**
 * Suite de pruebas de regresión P0 - Seguridad Crítica
 * Verifica XSS (Consultorio y Recepción), alineación cliente↔reglas (contacto,
 * cancelación pública con turnoId, auditoriaId en emergencia), endurecimiento
 * de firestore.rules y exclusiones de Firebase Hosting / .gitignore.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

test('Regresión de Seguridad P0 - Controles Críticos', async (t) => {
    await t.test('1. XSS en imprimirComprobanteCitacion() (js/consultorio.js): todos los campos escapados con escaparHTML', () => {
        const src = fs.readFileSync(path.join(ROOT, 'js/consultorio.js'), 'utf8');
        const fnMatch = src.match(/export function imprimirComprobanteCitacion\(\)\s*\{([\s\S]+?)\n\}/);
        assert.ok(fnMatch, 'Debe existir imprimirComprobanteCitacion() en js/consultorio.js');
        const body = fnMatch[1];

        // No debe interpolar directamente propiedades crudas de `c.` dentro del HTML de document.write
        const writeMatch = body.match(/printWin\.document\.write\(`([\s\S]+?)`\);/);
        assert.ok(writeMatch, 'Debe generar el documento imprimible');
        const htmlTemplate = writeMatch[1];

        assert.doesNotMatch(
            htmlTemplate,
            /\$\{c\.(pacienteNombre|pacienteDni|medico|especialidad|fecha|horario|motivoCitacion|codigoConfirmacion)\}/,
            'No debe interpolar campos sin escapar en printWin.document.write()'
        );
        assert.doesNotMatch(
            htmlTemplate,
            /\$\{linkCita\}/,
            'El enlace de citación debe interpolarse escapado (linkEsc)'
        );

        // Debe escapar todos los valores con escaparHTML y codificar c.id en la URL
        for (const campo of [
            'escaparHTML(c.pacienteNombre)',
            'escaparHTML(c.pacienteDni)',
            'escaparHTML(c.medico)',
            'escaparHTML(c.especialidad)',
            'escaparHTML(c.fecha)',
            'escaparHTML(c.horario)',
            'escaparHTML(c.motivoCitacion)',
            'escaparHTML(c.codigoConfirmacion)',
            'escaparHTML(linkCita)',
            'encodeURIComponent(c.id'
        ]) {
            assert.ok(body.includes(campo), `Debe aplicar ${campo} en imprimirComprobanteCitacion()`);
        }
    });

    await t.test('2. XSS en Recepción (js/recepcion.js): botones de agenda usan data-* y this.dataset.* sin interpolar en onclick', () => {
        const src = fs.readFileSync(path.join(ROOT, 'js/recepcion.js'), 'utf8');
        const fnMatch = src.match(/export async function generarAgendaRecepcion\(\)\s*\{([\s\S]+?)\n\}/);
        assert.ok(fnMatch, 'Debe existir generarAgendaRecepcion() en js/recepcion.js');
        const body = fnMatch[1];

        // No debe existir ningún onclick con interpolación `${...}` dentro del atributo
        assert.doesNotMatch(
            body,
            /onclick="[^"]*\$\{/,
            'No deben interpolarse variables dentro de atributos onclick="..." en generarAgendaRecepcion()'
        );

        // Debe usar patrón seguro data-* + this.dataset.*
        assert.match(body, /onclick="reprogramarTurnoRecepcion\(this\.dataset\.id,\s*this\.dataset\.nombre,\s*this\.dataset\.hora\)"/);
        assert.match(body, /onclick="imprimirComprobanteTurnoRecepcion\(this\.dataset\.id,\s*this\.dataset\.nombre,\s*this\.dataset\.dni,\s*this\.dataset\.hora,\s*this\.dataset\.codigo\)"/);
        assert.match(body, /onclick="registrarLlegadaRecepcion\(this\.dataset\.id\)"/);
        assert.match(body, /onclick="cancelarTurnoRecepcion\(this\.dataset\.id\)"/);
        assert.match(body, /onclick="llamarPacienteRecepcion\(this\.dataset\.id\)"/);
        assert.match(body, /data-nombre="\$\{pacNomEsc\}"/);
    });

    await t.test('3. Cancelación pública (js/publico.js): guarda turnoId en disponibilidad al reservar y al confirmar citación', () => {
        const src = fs.readFileSync(path.join(ROOT, 'js/publico.js'), 'utf8');

        const reservarMatch = src.match(/export async function confirmarTurnoFirebase\(\)\s*\{([\s\S]+?)\n\}/);
        assert.ok(reservarMatch, 'Debe existir confirmarTurnoFirebase()');
        assert.match(
            reservarMatch[1],
            /batch\.set\(slotRef,\s*\{[\s\S]*?turnoId:\s*turnoId[\s\S]*?\}\)/,
            'confirmarTurnoFirebase() debe guardar turnoId dentro del documento de disponibilidad'
        );

        const citacionMatch = src.match(/export async function confirmarHorarioCitacionPaciente\(\)\s*\{([\s\S]+?)\n\}/);
        assert.ok(citacionMatch, 'Debe existir confirmarHorarioCitacionPaciente()');
        assert.match(
            citacionMatch[1],
            /batch\.set\(doc\(db,\s*"disponibilidad",\s*slotId\),\s*\{[\s\S]*?turnoId:\s*citaId[\s\S]*?\}\)/,
            'confirmarHorarioCitacionPaciente() debe guardar turnoId dentro del documento de disponibilidad'
        );
    });

    await t.test('4. Auditoría atómica en emergencia (js/consultorio.js): acceso incluye auditoriaId en batch', () => {
        const src = fs.readFileSync(path.join(ROOT, 'js/consultorio.js'), 'utf8');

        const buscarMatch = src.match(/export async function buscarPacientePorDni\([\s\S]+?\n\}/);
        assert.ok(buscarMatch, 'Debe existir buscarPacientePorDni()');
        assert.match(buscarMatch[0], /auditoriaId:\s*auditRef\.id/, 'Alta inicial debe vincular auditoriaId en acceso');

        const emergMatch = src.match(/export async function ejecutarAccesoEmergencia\(\)\s*\{([\s\S]+?)\n\}/);
        assert.ok(emergMatch, 'Debe existir ejecutarAccesoEmergencia()');
        assert.match(emergMatch[1], /auditoriaId:\s*auditRef\.id/, 'Acceso de emergencia debe vincular auditoriaId en acceso');
    });

    await t.test('5. Endurecimiento de firestore.rules: activo != false, contacto mapa/legado, disponibilidad anti-DoS y acceso validado', () => {
        const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');

        // 5a. Chequeo activo != false
        assert.match(rules, /function isUserActivo\(userDoc\)\s*\{\s*return userDoc\.get\('activo',\s*true\)\s*==\s*true;\s*\}/);
        assert.match(rules, /function isSuperAdminDoc\(userDoc\)\s*\{[\s\S]*?isUserActivo\(userDoc\)/);
        assert.match(rules, /function isRecepcionDoc\(userDoc\)\s*\{[\s\S]*?isUserActivo\(userDoc\)/);
        assert.match(rules, /function isMedicoDoc\(userDoc\)\s*\{[\s\S]*?isUserActivo\(userDoc\)/);
        assert.match(rules, /function isEnfermeriaDoc\(userDoc\)\s*\{[\s\S]*?isUserActivo\(userDoc\)/);

        // 5b. Contacto de paciente acepta map { celular, email } y string legado
        assert.match(rules, /function isValidContactoPaciente\(contacto\)/);
        assert.match(rules, /contacto\.keys\(\)\.hasOnly\(\['celular',\s*'email'\]\)/);
        assert.match(rules, /contacto\.celular\.size\(\)\s*<=\s*30/);
        assert.match(rules, /contacto\.email\.size\(\)\s*<=\s*100/);

        // 5c. Disponibilidad exige turnoId obligatorio, slotId determinista y existsAfter(/turnos/...)
        assert.match(rules, /function isValidDisponibilidadCreate\(slotId\)/);
        assert.match(rules, /'turnoId'\s+in\s+data/);
        assert.match(rules, /slotId\s*==\s*data\.medicoUid\s*\+\s*'_'\s*\+\s*data\.fecha\s*\+\s*'_'\s*\+\s*data\.horario\[0:2\]\s*\+\s*data\.horario\[3:5\]/);
        assert.match(rules, /existsAfter\(\/databases\/\$\(database\)\/documents\/turnos\/\$\(data\.turnoId\)\)/);

        // 5d. Acceso HC valida turno existente/perteneciente o auditoría en el mismo batch
        assert.match(rules, /function tieneTurnoValidoParaPaciente\(pacienteId,\s*turnoId\)/);
        assert.match(rules, /function tieneAuditoriaEmergenciaEnBatch\(pacienteId\)/);
        assert.match(rules, /existsAfter\(\/databases\/\$\(database\)\/documents\/auditoria\/\$\(data\.auditoriaId\)\)/);
    });

    await t.test('6. Hosting ignore, índices de Firestore y .gitignore: sin exposición de archivos internos ni .git', () => {
        const firebaseCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase.json'), 'utf8'));
        assert.strictEqual(firebaseCfg.firestore.indexes, 'firestore.indexes.json');

        const ignore = firebaseCfg.hosting.ignore;
        for (const pattern of [
            '**/.*/**',
            'dist/**',
            'presentacion-publica/**',
            'presentacion-inversores/**',
            'presentacion/**',
            'capturas-articulo/**',
            'img_informe/**',
            'pdf-directorio/**',
            'archivo/**',
            'scratch/**',
            'tools/**',
            '*.docx',
            '*.log',
            'actions.log',
            'firestore-debug.log',
            '*.gif',
            '*.png',
            'original_informe_apa.txt'
        ]) {
            assert.ok(ignore.includes(pattern), `firebase.json hosting.ignore debe incluir "${pattern}"`);
        }

        // Verificar con listFiles de firebase-tools que no se cuelan archivos prohibidos ni se pierden imágenes de img/
        const { listFiles } = require('../node_modules/firebase-tools/lib/listFiles');
        const deployFiles = listFiles(path.resolve(ROOT, firebaseCfg.hosting.public), ignore).map(f => f.replace(/\\/g, '/'));

        assert.ok(deployFiles.includes('index.html'), 'Debe incluir index.html');
        assert.ok(deployFiles.includes('panel.html'), 'Debe incluir panel.html');
        assert.ok(deployFiles.includes('turnero.html'), 'Debe incluir turnero.html');
        assert.ok(deployFiles.includes('img/LogoHospital.png'), 'Debe preservar img/LogoHospital.png');
        assert.ok(!deployFiles.some(f => f.startsWith('.git/') || f.startsWith('.venv/') || f.startsWith('.jdk21/') || f.startsWith('.github/')), 'No debe exponer directorios ocultos (.git, .venv, .jdk21, .github)');
        assert.ok(!deployFiles.some(f => f.startsWith('dist/') || f.startsWith('presentacion') || f.startsWith('archivo/') || f.startsWith('scratch/') || f.startsWith('tools/') || f.startsWith('scripts/')), 'No debe exponer carpetas internas');
        assert.ok(!deployFiles.includes('firebase.emulator.json'), 'No debe exponer firebase.emulator.json en Hosting');
        assert.ok(!deployFiles.some(f => f.endsWith('.docx') || f.endsWith('.log') || f.endsWith('.gif') || f === 'original_informe_apa.txt' || f === 'login_cargando.png'), 'No debe exponer documentos, logs ni capturas de raíz');

        const gitignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
        assert.match(gitignore, /^\.venv\/$/m, '.gitignore debe incluir .venv/');
    });

    await t.test('7. Consulta directa HC (js/consultorio.js): sin bypass "consulta_directa", resuelve turno real o abre modal Break-Glass y evita update en acceso', () => {
        const src = fs.readFileSync(path.join(ROOT, 'js/consultorio.js'), 'utf8');

        assert.doesNotMatch(src, /"consulta_directa"|'consulta_directa'/, 'No debe intentar escribir turnoId inventado "consulta_directa"');
        assert.match(src, /abrirModal\(['"]modal-acceso-emergencia['"]\)/, 'Sin turno asignado debe abrir el flujo Break-Glass auditado');
        assert.doesNotMatch(
            src,
            /setDoc\(doc\(db,\s*"pacientes",\s*pacienteId,\s*"acceso",\s*sesionActual\.uid\),[\s\S]{0,180}\{\s*merge:\s*true\s*\}/,
            'llamarPaciente() no debe usar merge:true sobre acceso existente (dispararía update denegado)'
        );
    });

    await t.test('8. Modo emulador opt-in (js/firebase.js): estrictamente acotado a localhost/127.0.0.1 y ?emulator=1', () => {
        const src = fs.readFileSync(path.join(ROOT, 'js/firebase.js'), 'utf8');

        assert.match(src, /connectFirestoreEmulator\(db,\s*"127\.0\.0\.1",\s*8080\)/, 'Debe conectar al emulador de Firestore local');
        assert.match(src, /connectAuthEmulator\(auth,\s*"http:\/\/127\.0\.0\.1:9099"/, 'Debe conectar al emulador de Auth local');
        assert.match(src, /hostname === "localhost" \|\| window\.location\.hostname === "127\.0\.0\.1"/, 'Debe restringir el modo emulador únicamente a localhost/127.0.0.1');
        assert.match(src, /new URLSearchParams\(window\.location\.search\)\.get\("emulator"\) === "1"/, 'Debe requerir explícitamente el parámetro ?emulator=1');
    });
});
