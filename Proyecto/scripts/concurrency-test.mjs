/**
 * Prueba de concurrencia contra la API real (SQL Server incluido).
 *
 * Escenario 1: N usuarios distintos se inscriben a la vez en una actividad de cupo reducido.
 *              Debe haber exactamente `capacity` inscripciones y el resto recibe ACTIVITY_FULL.
 * Escenario 2: UN usuario envía varias inscripciones simultáneas a la misma actividad.
 *              Debe haber exactamente 1 inscripción y el resto recibe ALREADY_REGISTERED.
 * Escenario 3: ese usuario cancela su inscripción varias veces a la vez.
 *              Debe haber exactamente 1 cancelación (204) y el resto REGISTRATION_ALREADY_CANCELED.
 * Escenario 4: un inscrito cancela y los que no obtuvieron cupo intentan entrar a la vez.
 *              Exactamente 1 toma el cupo liberado y el resto recibe ACTIVITY_FULL.
 *
 * Requisitos: API en marcha con THROTTLE_ENABLED=false en el .env (el login permite 5 intentos
 * por minuto y este script inicia sesión con muchos usuarios).
 *
 * Uso: node scripts/concurrency-test.mjs [baseUrl] [actividadCupoReducido] [actividadLibre] [usuarios]
 *      node scripts/concurrency-test.mjs http://localhost:3000 2 1 20
 */
const [baseUrl = 'http://localhost:3000', smallId = '2', openId = '1', usersArg = '20'] =
  process.argv.slice(2);
const USERS = Number(usersArg);
const PASSWORD = 'Segura12345';
const runId = Date.now();

const call = async (method, path, body, token) => {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, body: json };
};
const post = (path, body, token) => call('POST', path, body, token);
const del = (path, token) => call('DELETE', path, null, token);

const outcome = (r) =>
  r.status === 201 || r.status === 204 ? `${r.status} OK` : `${r.status} ${r.body.code ?? r.body.message}`;

const tally = (results) => {
  const counts = {};
  for (const r of results) counts[outcome(r)] = (counts[outcome(r)] ?? 0) + 1;
  return counts;
};

async function createUser(i) {
  const email = `carga${runId}-${i}@demo.edu`;
  const reg = await post('/auth/register', { email, password: PASSWORD, fullName: `Carga ${i}` });
  if (reg.status !== 201) throw new Error(`Registro falló (${reg.status}): ${JSON.stringify(reg.body)}`);
  const login = await post('/auth/login', { email, password: PASSWORD });
  if (login.status === 429) {
    throw new Error('Login limitado (429). Pon THROTTLE_ENABLED=false en el .env y reinicia la API.');
  }
  if (login.status !== 200) throw new Error(`Login falló (${login.status})`);
  return login.body.accessToken;
}

async function main() {
  console.log(`Creando ${USERS} usuarios de prueba...`);
  const tokens = [];
  for (let i = 0; i < USERS; i++) tokens.push(await createUser(i));

  console.log(`\nEscenario 1: ${USERS} usuarios distintos, misma actividad (#${smallId}), a la vez`);
  const race = await Promise.all(
    tokens.map((t) => post(`/activities/${smallId}/registrations`, null, t)),
  );
  const raceCounts = tally(race);
  console.log(raceCounts);
  const won = raceCounts['201 OK'] ?? 0;
  console.log(`  Inscripciones exitosas: ${won}`);
  console.log('  Esperado: tantas como cupos libres tenía la actividad; el resto, 409 ACTIVITY_FULL.');

  console.log(`\nEscenario 2: un solo usuario, 5 peticiones simultáneas a la actividad #${openId}`);
  const dup = await Promise.all(
    Array.from({ length: 5 }, () => post(`/activities/${openId}/registrations`, null, tokens[0])),
  );
  const dupCounts = tally(dup);
  console.log(dupCounts);
  console.log(`  Inscripciones exitosas: ${dupCounts['201 OK'] ?? 0}`);
  console.log('  Esperado: exactamente 1; el resto, 409 ALREADY_REGISTERED.');

  // Escenario 3: el mismo usuario cancela su inscripción varias veces a la vez.
  const myRegistration = dup.find((r) => r.status === 201)?.body.id;
  let cancelRace = [];
  if (myRegistration) {
    console.log(`\nEscenario 3: un solo usuario, 5 cancelaciones simultáneas de la inscripción #${myRegistration}`);
    cancelRace = await Promise.all(
      Array.from({ length: 5 }, () => del(`/registrations/${myRegistration}`, tokens[0])),
    );
    const cancelCounts = tally(cancelRace);
    console.log(cancelCounts);
    console.log(`  Cancelaciones exitosas: ${cancelCounts['204 OK'] ?? 0}`);
    console.log('  Esperado: exactamente 1 (el cupo se libera una sola vez); el resto, 409 REGISTRATION_ALREADY_CANCELED.');
  } else {
    console.log('\nEscenario 3 omitido: el escenario 2 no dejó una inscripción (¿actividad sucia?).');
  }

  // Escenario 4: al cancelar un ganador se libera exactamente un cupo, y lo toma uno solo de los que esperaban.
  const winnerIndex = race.findIndex((r) => r.status === 201);
  const losers = race
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => r.status === 409)
    .map(({ i }) => i);
  let refill = [];
  let freed = [];
  if (winnerIndex >= 0 && losers.length >= 2) {
    console.log(`\nEscenario 4: un inscrito cancela en la actividad #${smallId} y ${losers.length} usuarios sin cupo intentan entrar a la vez`);
    const freeing = await del(`/registrations/${race[winnerIndex].body.id}`, tokens[winnerIndex]);
    freed = [freeing];
    console.log(`  Cancelación: ${outcome(freeing)} (esperado 204 OK)`);
    refill = await Promise.all(
      losers.map((i) => post(`/activities/${smallId}/registrations`, null, tokens[i])),
    );
    const refillCounts = tally(refill);
    console.log(refillCounts);
    console.log(`  Inscripciones exitosas: ${refillCounts['201 OK'] ?? 0}`);
    console.log('  Esperado: exactamente 1 (el cupo liberado); el resto, 409 ACTIVITY_FULL.');
  } else {
    console.log('\nEscenario 4 omitido: el escenario 1 no dejó ganadores y perdedores (¿actividad sucia?).');
  }

  const unexpected = [...race, ...dup, ...cancelRace, ...freed, ...refill].filter(
    (r) => ![201, 204, 409].includes(r.status),
  );
  if (unexpected.length) {
    console.log('\nRespuestas inesperadas:', unexpected.slice(0, 3));
    process.exitCode = 1;
  }

  console.log('\nVerifica en la base que no hay sobrecupo:');
  console.log(`  SELECT id, capacity, enrolled FROM Activities WHERE id IN (${smallId}, ${openId});`);
  console.log(
    `  SELECT activityId, COUNT(*) AS activas FROM Registrations WHERE status = 'ACTIVE' GROUP BY activityId;`,
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
