# Revisión de la integración de sedes

Esta revisión describe el estado del código; no significa que la integración esté lista para producción. El filtrado por sede todavía no se aplica de forma general.

## Modelo y migración

- `sites`, `season_sites` y `user_sites` representan sedes y sus asignaciones. `teams`, `students` y `guardians` tienen `siteID` nullable. La migración `sites_v1` asigna los registros existentes a Casa Central y se probó en la base de desarrollo.
- Las temporadas y usuarios permiten configurar sedes. Las nuevas altas de equipos, estudiantes y apoderados y las importaciones usan la sede seleccionada si está activa en la temporada.
- La ejecución de TypeORM usa `synchronize: true`. La migración de producción debe planificarse con una copia de respaldo, la aplicación detenida y validación de conteos y relaciones antes y después; el DDL de MySQL no es transaccional.
- La asignación de estudiante a equipo y el vínculo con apoderado validan temporada y sede. Falta definir cómo manejar un apoderado asociado a alumnas de distintas sedes. No se debe desactivar una sede en una temporada sin considerar sus registros existentes.

## Acceso y sesión

- `seasonAccess.js` comprueba temporadas, no sedes. El JWT contiene rol y temporadas; las asignaciones pueden cambiar durante la vigencia del token. Las autorizaciones de sede deben consultar información actualizada del servidor.
- `siteAccess.js` define la visibilidad utilizada por las consultas y Socket.IO. La sede seleccionada debe estar asignada al usuario y activa en la temporada. Un administrador o superadministrador asignado a ambas sedes puede consultar ambas desde Casa Central; desde San Felipe ve solo San Felipe. Los voluntarios ven únicamente la sede seleccionada.
- El selector general carga las sedes asignadas y activas y conserva la selección. `siteSafetyGate` consulta las asignaciones vigentes y bloquea desde San Felipe las rutas que todavía no admiten filtros por sede; el autorregistro propio valida sus sedes por separado.

## Rutas y datos

- `seasons` permite configurar las sedes activas, impidiendo desactivar una sede con equipos, estudiantes o apoderados. `seasonDates` y la ruta de aprendizaje requieren comprobación de acceso por temporada. Se protegió la eliminación de fechas con autenticación y rol de superadministrador.
- `users` permite seleccionar sedes en el formulario y filtra los usuarios y sus operaciones por las sedes visibles. Los administradores no pueden modificar las sedes de un superadministrador.
- `students`, `guardians` y `teams` filtran listados y verifican recursos por ID, temporada y sede. La asignación de estudiantes y mentores valida su sede.
- `attendance` exige autenticación, toma el usuario del token y filtra escaneos, historial, estadísticas, informes y operaciones manuales por sede y temporada.
- `mentor-attendance` guarda la sede del marcaje y filtra listados, informes y escaneo QR; el autorregistro por ubicación verifica las sedes asignadas y activas. La migración `migrate:mentor-sites` asigna los marcajes históricos a Casa Central.
- `teamChecklists` filtra equipos y acciones por ID. Las revisiones masivas requieren seleccionar Casa Central y tener acceso administrativo a ambas sedes hasta que sus ejecuciones puedan separarse por sede. La auditoría de correos filtra el listado, los detalles y las categorías por la sede registrada; los registros sin sede solo se muestran a administradores con acceso a ambas sedes desde Casa Central. La importación fija y valida sede tanto en la vista previa como en el guardado.
- Socket.IO autentica el token, comprueba temporada y sede asignada al unirse y distribuye eventos por salas de sede. Al cambiar asignaciones o sedes activas desde la aplicación se desconectan las sesiones para que vuelvan a validar sus permisos.

## Interfaz y verificaciones pendientes

- Están adaptadas las pantallas de temporadas, usuarios y autorregistro, junto con los filtros usados por equipos, estudiantes, apoderados, importación, asistencia, informes y checklists individuales. Falta adaptar las funciones bloqueadas indicadas arriba.
- San Felipe requiere las variables `MENTOR_CHECKIN_SAN_FELIPE_*` con coordenadas verificadas. Si faltan o son inválidas, el registro por ubicación queda deshabilitado para esa sede. Se conservan las validaciones de antigüedad, precisión, distancia y margen de incertidumbre.
- Probar contra MySQL todas las combinaciones de usuario y sede seleccionada, consultas y modificaciones directas por ID, fechas y temporadas ajenas, importaciones, Socket.IO, QR y ubicación. Verificar registros existentes y nuevas altas, y comprobar que no hay pérdida ni cruces de datos.
