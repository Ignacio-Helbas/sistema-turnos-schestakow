/**
 * Orquestador local de pruebas contra Emuladores de Firebase
 * Levanta hosting + firestore + auth con firebase.emulator.json y carga
 * automáticamente scripts/seed-emulador.js apenas los puertos quedan listos.
 *
 * Uso:
 *   npm run dev:emulator
 *   (o: node scripts/iniciar-emulador.js)
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { seedEmulador } = require('./seed-emulador.js');

const ROOT = path.resolve(__dirname, '..');
const PROJECT_ID = 'sistema-turnos-utn';

function prepararEntorno() {
    const env = { ...process.env };
    const jdkLocal = path.join(ROOT, '.jdk21', 'jdk-21.0.6+7');
    if (fs.existsSync(path.join(jdkLocal, 'bin', 'java.exe')) || fs.existsSync(path.join(jdkLocal, 'bin', 'java'))) {
        env.JAVA_HOME = jdkLocal;
        env.PATH = `${path.join(jdkLocal, 'bin')}${path.delimiter}${env.PATH || ''}`;
    }
    const configLocal = path.join(ROOT, '.config');
    if (fs.existsSync(configLocal)) {
        env.XDG_CONFIG_HOME = configLocal;
    }
    env.NO_PROXY = '127.0.0.1,localhost';
    env.no_proxy = '127.0.0.1,localhost';
    delete env.HTTP_PROXY;
    delete env.HTTPS_PROXY;
    delete env.http_proxy;
    delete env.https_proxy;
    return env;
}

async function esperarPuerto(url, timeoutMs = 45000) {
    const inicio = Date.now();
    while (Date.now() - inicio < timeoutMs) {
        try {
            await fetch(url, { method: 'GET' });
            return;
        } catch (_) {
            await new Promise((r) => setTimeout(r, 500));
        }
    }
    throw new Error(`Timeout esperando a ${url}`);
}

async function main() {
    const env = prepararEntorno();
    const isWin = process.platform === 'win32';
    const firebaseBin = path.join(ROOT, 'node_modules', '.bin', isWin ? 'firebase.cmd' : 'firebase');

    if (!fs.existsSync(firebaseBin)) {
        console.error('No se encontró node_modules/.bin/firebase. Ejecutá primero "npm install".');
        process.exit(1);
    }

    const args = [
        'emulators:start',
        '--config', 'firebase.emulator.json',
        '--only', 'hosting,firestore,auth',
        '--project', PROJECT_ID
    ];

    const child = isWin
        ? spawn('cmd.exe', ['/d', '/s', '/c', `"${firebaseBin}" ${args.join(' ')}`], {
            cwd: ROOT,
            env,
            stdio: 'inherit'
        })
        : spawn(firebaseBin, args, {
            cwd: ROOT,
            env,
            stdio: 'inherit'
        });

    let cerrado = false;
    child.on('exit', (code) => {
        cerrado = true;
        process.exit(code ?? 0);
    });

    const detener = () => {
        if (!cerrado) {
            child.kill('SIGINT');
        }
    };
    process.on('SIGINT', detener);
    process.on('SIGTERM', detener);

    try {
        await Promise.all([
            esperarPuerto('http://127.0.0.1:9099/'),
            esperarPuerto('http://127.0.0.1:8080/'),
            esperarPuerto('http://127.0.0.1:5000/')
        ]);
        if (cerrado) return;

        const { fechaCita } = await seedEmulador({ limpiar: true });
        console.log('\n====================================================================');
        console.log(' EMULADORES LISTOS Y SEMBRADOS (sin conexión a producción)');
        console.log('====================================================================');
        console.log(' URLs para abrir en el navegador:');
        console.log('   Portal público:  http://127.0.0.1:5000/index.html?emulator=1');
        console.log('   Panel interno:   http://127.0.0.1:5000/panel.html?emulator=1');
        console.log('   Emulator UI:     http://127.0.0.1:4000');
        console.log('');
        console.log(' Credenciales de prueba:');
        console.log('   Médico:          medico.demo@schestakow.local     / Demo1234!');
        console.log('   Recepción:       recepcion.demo@schestakow.local  / Demo1234!');
        console.log('   Administración:  admin.demo@schestakow.local      / Demo1234!');
        console.log('');
        console.log(' Datos precargados:');
        console.log(`   DNI 30111222 (Juan Pérez):  turno pendiente CITA2026 (${fechaCita})`);
        console.log('   DNI 30222333 (María López): paciente existente sin turno (Acceso Emergencia)');
        console.log('   DNI nuevo (ej. 40555666):   para probar alta de paciente { celular, email }');
        console.log('====================================================================');
        console.log(' Presioná Ctrl+C para detener los emuladores.\n');
    } catch (err) {
        console.error('\n[iniciar-emulador] Error al sembrar el emulador:', err.message || err);
        detener();
        process.exit(1);
    }
}

main();
