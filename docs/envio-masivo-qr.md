# Envío masivo de QR

El panel está en la lista de estudiantes y está disponible para administradores y superadministradores. Toma las estudiantes visibles con los filtros actuales y permite enviar a la estudiante, al apoderado o a ambos. Antes de iniciar muestra la cantidad de estudiantes, correos y registros que se omitirán. Se puede reenviar solo QR existentes o generar los que falten.

La preparación y la cola de correos se conservan en la base de datos. El panel muestra el estado de cada dirección: preparando, en cola, enviando, enviado o error. El envío continúa mientras el backend esté en marcha, incluso si se cierra la página; al abrirla nuevamente se puede consultar el último envío de la misma temporada y sede permitida. Los errores de entrega usan los reintentos existentes de la cola.

Los intentos de entrega masivos quedan separados por al menos un segundo. La cola utiliza un bloqueo de MySQL para coordinar los procesos que compartan la misma base de datos. Los correos distintos del envío masivo no tienen esa espera añadida.

Antes de desplegar, ejecuta `npm run migrate:bulk-qr` desde `backend` con la base de datos correcta configurada. El comando crea únicamente las tablas nuevas del envío masivo y puede ejecutarse nuevamente. El backend también conserva su configuración existente de sincronización de TypeORM.
