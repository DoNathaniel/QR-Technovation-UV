# Migración de sedes

La migración conserva los identificadores y asigna los datos históricos a Casa Central: activa esa sede en todas las temporadas existentes, la asigna a los usuarios existentes y vincula equipos, estudiantes, apoderados y marcajes de voluntarios que todavía no tengan sede. Las fechas, asistencias de estudiantes y demás relaciones conservan sus vínculos existentes.

Antes de actualizar una instalación existente, detén la aplicación y sus procesos de trabajo y realiza una copia de respaldo de la base. Con el `.env` del backend apuntando a la base que se va a migrar, ejecuta desde `backend` y en este orden:

```sh
npm run migrate:sites
npm run migrate:mentor-sites
npm run migrate:mail-sites
```

Las migraciones registran su finalización y admiten una nueva ejecución. La auditoría identifica la sede mediante la alumna, asistencia de mentor o equipo relacionado; si no puede determinarla, asigna el registro histórico a Casa Central. Los nuevos correos guardan su sede al encolarse. MySQL confirma las operaciones de cambio de esquema de forma implícita: no hay reversión transaccional completa. Si una falla, revisa el error antes de reintentar; para volver al estado anterior utiliza la copia de respaldo. No inicies la nueva versión hasta completar las migraciones y verificar los conteos y las relaciones. El backend usa `synchronize: true`, por lo que el orden de ejecución es importante.

Las temporadas y usuarios existentes quedan inicialmente con Casa Central asignada. Para usar San Felipe, activa la sede en cada temporada correspondiente y asígnala a las personas desde Usuarios. Las coordenadas y límites del autorregistro se configuran con las variables `MENTOR_CHECKIN_SAN_FELIPE_*` de `backend/.env.example`; sin valores válidos, ese marcaje queda deshabilitado.

En desarrollo se probó la migración y se verificó que no quedaron equipos, estudiantes, apoderados ni marcajes de voluntarios sin sede. El script `node scripts/test-site-integration.js` prueba el aislamiento en una base local de desarrollo y revierte sus datos temporales.
