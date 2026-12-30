/**
 * Seed de datos de prueba representativos para los Emuladores Locales de Firebase
 * (Auth 127.0.0.1:9099 + Firestore 127.0.0.1:8080).
 *
 * SEGURIDAD: Las URLs están fijadas exclusivamente a 127.0.0.1 (localhost);
 * este script nunca puede conectarse ni escribir en el proyecto real de producción.
 *
 * Uso:
 *   node scripts/seed-emulador.js
 */

'use strict';

const PROJECT_ID = 'sistema-turnos-utn';
const AUTH_HOST = 'http://127.0.0.1:9099';
const FIRESTORE_HOST = 'http://127.0.0.1:8080';

function obtenerProximoDiaHabilISO() {
    const fecha = new Date();
    fecha.setDate(fecha.getDate() + 1);
    while (fecha.getDay() === 0 || fecha.getDay() === 6) {
        fecha.setDate(fecha.getDate() + 1);
    }
    const y = fecha.getFullYear();
    const m = String(fecha.getMonth() + 1).padStart(2, '0');
    const d = String(fecha.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function toFirestoreValue(val) {
    if (val === null || val === undefined) {
        return { nullValue: null };
    }
    if (val instanceof Date) {
        return { timestampValue: val.toISOString() };
    }
    if (typeof val === 'boolean') {
        return { booleanValue: val };
    }
    if (typeof val === 'number') {
        if (Number.isInteger(val)) {
            return { integerValue: String(val) };
        }
        return { doubleValue: val };
    }
    if (typeof val === 'string') {
        return { stringValue: val };
    }
    if (Array.isArray(val)) {
        return { arrayValue: { values: val.map(toFirestoreValue) } };
    }
    if (typeof val === 'object') {
        const fields = {};
        for (const [k, v] of Object.entries(val)) {
            if (v !== undefined) {
                fields[k] = toFirestoreValue(v);
            }
        }
        return { mapValue: { fields } };
    }
    throw new Error(`Tipo no soportado para Firestore REST: ${typeof val}`);
}

function toFirestoreDoc(obj) {
    const fields = {};
    for (const [k, v] of Object.entries(obj)) {
        if (v !== undefined) {
            fields[k] = toFirestoreValue(v);
        }
    }
    return { fields };
}

async function fetchJson(url, options = {}) {
    const res = await fetch(url, options);
    const text = await res.text();
    let json = null;
    try {
        json = text ? JSON.parse(text) : null;
    } catch (_) {
        json = { raw: text };
    }
    if (!res.ok) {
        throw new Error(`HTTP ${res.status} en ${options.method || 'GET'} ${url}: ${text}`);
    }
    return json;
}

async function verificarEmuladoresActivos() {
    try {
        await fetch(`${AUTH_HOST}/`, { method: 'GET' });
    } catch (e) {
        throw new Error(
            `No se detectó el emulador de Auth en ${AUTH_HOST}. Levantá primero los emuladores con "npm run dev:emulator" o "firebase emulators:start --config firebase.emulator.json --only hosting,firestore,auth --project ${PROJECT_ID}".`
        );
    }
    try {
        await fetch(`${FIRESTORE_HOST}/`, { method: 'GET' });
    } catch (e) {
        throw new Error(
            `No se detectó el emulador de Firestore en ${FIRESTORE_HOST}. Levantá primero los emuladores locales.`
        );
    }
}

async function limpiarEmuladores() {
    await fetchJson(`${AUTH_HOST}/emulator/v1/projects/${PROJECT_ID}/accounts`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer owner' }
    });
    await fetchJson(
        `${FIRESTORE_HOST}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`,
        {
            method: 'DELETE',
            headers: { Authorization: 'Bearer owner' }
        }
    );
}

async function crearUsuarioAuth({ uid, email, password, displayName }) {
    await fetchJson(`${AUTH_HOST}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer owner'
        },
        body: JSON.stringify({
            localId: uid,
            email,
            password,
            displayName,
            emailVerified: true
        })
    });
}

async function setDocFirestore(docPath, data) {
    const url = `${FIRESTORE_HOST}/v1/projects/${PROJECT_ID}/databases/(default)/documents/${docPath}`;
    await fetchJson(url, {
        method: 'PATCH',
        headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer owner'
        },
        body: JSON.stringify(toFirestoreDoc(data))
    });
}

async function seedEmulador({ limpiar = true } = {}) {
    await verificarEmuladoresActivos();

    if (limpiar) {
        await limpiarEmuladores();
    }

    const ahora = new Date();
    const fechaCita = obtenerProximoDiaHabilISO();

    // 1. Cuentas de Firebase Auth (emulador local)
    const cuentas = [
        {
            uid: 'med_demo_carlos',
            email: 'medico.demo@schestakow.local',
            password: 'Demo1234!',
            displayName: 'Dr. Carlos Méndez'
        },
        {
            uid: 'recep_demo_laura',
            email: 'recepcion.demo@schestakow.local',
            password: 'Demo1234!',
            displayName: 'Laura Gómez'
        },
        {
            uid: 'admin_demo_root',
            email: 'admin.demo@schestakow.local',
            password: 'Demo1234!',
            displayName: 'Admin Emulador'
        }
    ];

    for (const c of cuentas) {
        await crearUsuarioAuth(c);
    }

    // 2. Perfiles institucionales en /usuarios y proyección pública en /medicos_publicos
    await setDocFirestore('usuarios/med_demo_carlos', {
        nombre: 'Dr. Carlos Méndez',
        correo: 'medico.demo@schestakow.local',
        rol: 'Médico',
        especialidad: 'Clínica Médica',
        consultorio: '3',
        activo: true,
        permisosAdicionales: [],
        creadoEn: ahora
    });

    await setDocFirestore('medicos_publicos/med_demo_carlos', {
        medicoUid: 'med_demo_carlos',
        nombre: 'Dr. Carlos Méndez',
        especialidad: 'Clínica Médica',
        consultorio: '3',
        activo: true,
        actualizadoEn: ahora
    });

    await setDocFirestore('usuarios/recep_demo_laura', {
        nombre: 'Laura Gómez',
        correo: 'recepcion.demo@schestakow.local',
        rol: 'Recepción',
        activo: true,
        permisosAdicionales: [],
        creadoEn: ahora
    });

    await setDocFirestore('usuarios/admin_demo_root', {
        nombre: 'Admin Emulador',
        correo: 'admin.demo@schestakow.local',
        rol: 'Administración',
        activo: true,
        permisosAdicionales: [],
        creadoEn: ahora
    });

    // 3. Configuración base de agenda
    await setDocFirestore('configuracion/general', {
        duracionBase: 15,
        actualizadoEn: ahora
    });

    // 4. Paciente existente #1 (con turno pendiente de confirmación de horario para el Dr. Méndez)
    await setDocFirestore('pacientes_por_dni/30111222', {
        pacienteId: 'PAC_DEMO_30111222',
        dni: '30111222',
        creadoEn: ahora
    });

    await setDocFirestore('pacientes/PAC_DEMO_30111222', {
        dni: '30111222',
        nombre: 'Juan',
        apellido: 'Pérez',
        fechaNacimiento: '1985-05-15',
        sexo: 'Masculino',
        cobertura: 'OSEP',
        contacto: {
            celular: '2604123456',
            email: 'juan.perez@demo.local'
        },
        creadoEn: ahora,
        creadoPor: 'med_demo_carlos',
        esDemo: true
    });

    await setDocFirestore('pacientes/PAC_DEMO_30111222/clinico/resumen', {
        alergias: 'Penicilina',
        antecedentes: 'Hipertensión arterial leve',
        medicacion: 'Enalapril 10mg/día',
        actualizadoEn: ahora,
        actualizadoPor: 'med_demo_carlos'
    });

    // 5. Turno pendiente de confirmación de horario (flujo citación + confirmación/cancelación)
    await setDocFirestore('turnos/CITA2026', {
        especialidad: 'Clínica Médica',
        medico: 'Dr. Carlos Méndez',
        medicoUid: 'med_demo_carlos',
        fecha: fechaCita,
        horario: 'Pendiente',
        pacienteId: 'PAC_DEMO_30111222',
        pacienteNombre: 'Juan Pérez',
        pacienteDni: '30111222',
        pacienteCelular: '2604123456',
        pacienteEmail: 'juan.perez@demo.local',
        pacienteCobertura: 'OSEP',
        pacienteFechaNacimiento: '1985-05-15',
        codigoConfirmacion: 'CITA2026',
        canal: 'Seguimiento',
        estado: 'Pendiente de Horario',
        motivoCitacion: 'Control clínico de laboratorio (datos de emulador)',
        creadoEn: ahora,
        timestamp: ahora,
        creadoPor: 'med_demo_carlos',
        esDemo: true
    });

    // 6. Paciente existente #2 (SIN turno asignado al médico: sirve para probar búsqueda directa y Acceso de Emergencia)
    await setDocFirestore('pacientes_por_dni/30222333', {
        pacienteId: 'PAC_DEMO_30222333',
        dni: '30222333',
        creadoEn: ahora
    });

    await setDocFirestore('pacientes/PAC_DEMO_30222333', {
        dni: '30222333',
        nombre: 'María',
        apellido: 'López',
        fechaNacimiento: '1992-08-20',
        sexo: 'Femenino',
        cobertura: 'Sin Obra Social',
        contacto: {
            celular: '2604987654',
            email: 'maria.lopez@demo.local'
        },
        creadoEn: ahora,
        creadoPor: 'admin_demo_root',
        esDemo: true
    });

    await setDocFirestore('pacientes/PAC_DEMO_30222333/clinico/resumen', {
        alergias: 'Ninguna conocida',
        antecedentes: 'Asma leve en infancia',
        medicacion: 'Salbutamol a demanda',
        actualizadoEn: ahora,
        actualizadoPor: 'admin_demo_root'
    });

    return { fechaCita, cuentas };
}

if (require.main === module) {
    seedEmulador()
        .then(({ fechaCita }) => {
            console.log('\n=== Seed del Emulador Local completado (proyecto: sistema-turnos-utn) ===');
            console.log('Usuarios Auth + Firestore:');
            console.log('  - Médico:         medico.demo@schestakow.local     / Demo1234!  (Dr. Carlos Méndez - Clínica Médica)');
            console.log('  - Recepción:      recepcion.demo@schestakow.local  / Demo1234!  (Laura Gómez)');
            console.log('  - Administración: admin.demo@schestakow.local      / Demo1234!  (Admin Emulador)');
            console.log('Pacientes de prueba:');
            console.log(`  - DNI 30111222 (Juan Pérez):  CON turno pendiente de horario CITA2026 (${fechaCita})`);
            console.log('  - DNI 30222333 (María López): SIN turno asignado (ideal para probar Acceso de Emergencia / búsqueda directa)');
            console.log('  - Cualquier DNI nuevo (ej. 40555666): para probar alta de paciente nuevo con contacto { celular, email }');
            console.log('URLs locales (?emulator=1):');
            console.log('  - Portal público: http://127.0.0.1:5000/index.html?emulator=1');
            console.log('  - Panel interno:  http://127.0.0.1:5000/panel.html?emulator=1');
            console.log('  - Emulator UI:    http://127.0.0.1:4000\n');
        })
        .catch((err) => {
            console.error('[seed-emulador] Error:', err.message || err);
            process.exit(1);
        });
}

module.exports = { seedEmulador, obtenerProximoDiaHabilISO };
