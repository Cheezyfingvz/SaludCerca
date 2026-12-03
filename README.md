# SaludCerca API

API REST desarrollada con **Django 4.2 LTS** y **Django REST Framework** para la Evaluación Sumativa N° 4 de Programación Back End (INACAP).

## Contexto y Justificación Social (Chile)

En diversas comunas de Chile, los **operativos de salud vecinales** (toma de presión arterial, control oftalmológico, atención dental gratuita) y los **bancos solidarios de ayudas técnicas e insumos médicos** (sillas de ruedas, muletas, tensiómetros, insumos de curación — excluyendo fármacos controlados en cumplimiento de la normativa del **Instituto de Salud Pública, ISP**) suelen difundirse de manera fragmentada en redes sociales y grupos vecinales.

**SaludCerca API** centraliza estas iniciativas por comuna y tipo. Cuando una junta de vecinos, organización social o voluntario registra una dirección, el backend geocodifica automáticamente el punto mediante **Google Maps** y agrega los **3 centros de salud o farmacias más cercanos** en un radio de 2 km como red de respaldo ante cualquier eventualidad, operando con tolerancia total a fallos si el servicio externo no está disponible.

---

## Arquitectura

```mermaid
flowchart LR
    Cliente["Cliente REST (Postman / Insomnia / Frontend)"] -->|"Bearer JWT"| DRF["Django REST Framework"]
    DRF --> Auth["SimpleJWT (/api/auth/*)"]
    DRF --> Health["HealthCheck (/api/health/)"]
    DRF --> ViewSet["OperativoViewSet (/api/operativos/)"]
    ViewSet --> Guardian["IsOwnerOrReadOnlyGuardian (django-guardian)"]
    ViewSet --> Maps["operativos/maps_service.py (timeout=5s)"]
    Maps -->|"Geocoding (region=cl)"| Geo["Google Geocoding API"]
    Maps -->|"Nearby (hospital + pharmacy)"| Places["Google Places Legacy API"]
    ViewSet --> DB[("SQLite (local) / PostgreSQL (Render)")]
```

---

## Seguridad: JWT y Django Guardian

### Autenticación con SimpleJWT
- Todas las rutas de `/api/operativos/` exigen un token válido (`IsAuthenticated` global por defecto).
- `POST /api/auth/register/` valida que `password` y `password2` coincidan, ejecuta los validadores de contraseña de Django (`validate_password`), garantiza correo único y crea el usuario con `create_user` sin exponer la contraseña.
- `SIMPLE_JWT` emite tokens `access` con duración de **30 minutos**, `refresh` con duración de **1 día** y cabecera `Authorization: Bearer <access_token>`.

### Autorización por Objeto con Django Guardian
- `AUTHENTICATION_BACKENDS` habilita `ModelBackend` y `guardian.backends.ObjectPermissionBackend`, con `ANONYMOUS_USER_NAME = None`.
- En `OperativoViewSet.perform_create`, dentro de `transaction.atomic()`, el operativo se guarda con `organizador=request.user` y se asignan `change_operativo` y `delete_operativo` exclusivamente al creador mediante `assign_perm`.
- El permiso `IsOwnerOrReadOnlyGuardian` (`operativos/permissions.py`) permite métodos seguros (`GET`, `HEAD`, `OPTIONS`) a cualquier usuario autenticado, exige `operativos.change_operativo` para `PUT`/`PATCH` y exige `operativos.delete_operativo` para `DELETE`.

---

## Instalación Local (Windows PowerShell)

Requisitos: **Python 3.11** (recomendado `3.11.9`) o **3.12**.

```powershell
# 1. Crear y activar el entorno virtual con Python 3.11
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1

# 2. Instalar dependencias y validar compatibilidad
pip install -r requirements.txt
pip check

# 3. Crear archivo .env desde la plantilla y generar SECRET_KEY seguro
Copy-Item .env.example .env
python -c "from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())"
# Copie la clave generada en la variable SECRET_KEY de .env

# 4. Aplicar migraciones y ejecutar pruebas automatizadas
python manage.py check
python manage.py migrate
python manage.py test -v 2

# 5. Levantar el servidor de desarrollo
python manage.py runserver
```

---

## Endpoints de la API

| Método | Ruta | Autenticación | Headers | Descripción |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/` | Pública (`AllowAny`) | — | Interfaz web SPA (Tailwind CSS + JWT) conectada directamente a la API REST. |
| `GET` | `/api/health/` | Pública (`AllowAny`) | — | Verifica que el servicio está operativo (`{"status": "ok"}`). |
| `POST` | `/api/auth/register/` | Pública (`AllowAny`) | `Content-Type: application/json` | Registra un usuario nuevo sin exponer la contraseña. |
| `POST` | `/api/auth/login/` | Pública (`AllowAny`) | `Content-Type: application/json` | Devuelve pares de tokens JWT (`access` y `refresh`). |
| `POST` | `/api/auth/refresh/` | Pública (`AllowAny`) | `Content-Type: application/json` | Genera un nuevo `access` token a partir del `refresh` token. |
| `GET` | `/api/operativos/` | JWT (`IsAuthenticated`) | `Authorization: Bearer <token>` | Lista paginada (10 por página). Filtros opcionales: `?comuna=` y `?tipo=`. |
| `POST` | `/api/operativos/` | JWT (`IsAuthenticated`) | `Authorization: Bearer <token>`, `Content-Type: application/json` | Crea operativo, geolocaliza con Google Maps y asigna permisos Guardian al dueño. |
| `GET` | `/api/operativos/{id}/` | JWT (`IsAuthenticated`) | `Authorization: Bearer <token>` | Detalle de un operativo específico. |
| `PUT` / `PATCH` | `/api/operativos/{id}/` | JWT + `change_operativo` | `Authorization: Bearer <token>`, `Content-Type: application/json` | Actualiza el operativo. Solo reconsulta Google Maps si cambia `direccion` o `comuna`. |
| `DELETE` | `/api/operativos/{id}/` | JWT + `delete_operativo` | `Authorization: Bearer <token>` | Elimina el operativo (solo el organizador propietario). |

---

## Ejemplos JSON para Postman / Insomnia

### 1. Registro de usuario (`POST /api/auth/register/`)
```json
{
  "username": "junta_cerrillos",
  "email": "coordinacion@juntacerrillos.cl",
  "password": "SaludCerca2026!",
  "password2": "SaludCerca2026!"
}
```

### 2. Inicio de sesión (`POST /api/auth/login/`)
```json
{
  "username": "junta_cerrillos",
  "password": "SaludCerca2026!"
}
```

### 3. Creación de operativo en Cerrillos (`POST /api/operativos/`)
Header requerido: `Authorization: Bearer <access_token>`

```json
{
  "titulo": "Operativo Preventivo Toma de Presión y Control Dental",
  "tipo": "Operativo Preventivo",
  "descripcion_insumo_o_especialidad": "Toma gratuita de presión arterial, control de glicemia capilar y evaluación odontológica básica.",
  "comuna": "Cerrillos",
  "direccion": "Avenida Pedro Aguirre Cerda 5840",
  "fecha_horario": "2026-12-18T10:00:00-03:00",
  "cupos_o_stock": 60
}
```

### 4. Respuesta esperada `201 Created` (con `centros_apoyo_cercanos`)
```json
{
  "id": 1,
  "titulo": "Operativo Preventivo Toma de Presión y Control Dental",
  "tipo": "Operativo Preventivo",
  "descripcion_insumo_o_especialidad": "Toma gratuita de presión arterial, control de glicemia capilar y evaluación odontológica básica.",
  "comuna": "Cerrillos",
  "direccion": "Avenida Pedro Aguirre Cerda 5840",
  "direccion_formateada": "Av. Pedro Aguirre Cerda 5840, Cerrillos, Región Metropolitana, Chile",
  "latitud": "-33.495123",
  "longitud": "-70.713457",
  "centros_apoyo_cercanos": {
    "mensaje": "Se encontraron 3 centros de apoyo cercanos.",
    "centros": [
      {
        "nombre": "Farmacia Comunal Cerrillos",
        "direccion": "Av. Pedro Aguirre Cerda 5890, Cerrillos",
        "distancia_m": 185
      },
      {
        "nombre": "CESFAM Dr. Norman Voullieme",
        "direccion": "Salomón Sack 631, Cerrillos",
        "distancia_m": 740
      },
      {
        "nombre": "SAR Enfermera Sofía Pincheira",
        "direccion": "Av. Las Torres 7590, Cerrillos",
        "distancia_m": 1320
      }
    ]
  },
  "fecha_horario": "2026-12-18T10:00:00-03:00",
  "cupos_o_stock": 60,
  "organizador": "junta_cerrillos",
  "creado_en": "2026-12-02T22:55:10-03:00"
}
```

### 5. Actualización de dirección hacia Maipú (`PATCH /api/operativos/1/`)
Al cambiar `direccion` o `comuna`, el backend vuelve a consultar Google Maps automáticamente (un `PATCH` de `cupos_o_stock` o `titulo` no realiza llamadas externas):

```json
{
  "comuna": "Maipú",
  "direccion": "Avenida Pajaritos 2077"
}
```

### 6. Ejemplo de Banco de Insumos en Maipú (`POST /api/operativos/`)
```json
{
  "titulo": "Banco Solidario de Muletas y Sillas de Ruedas",
  "tipo": "Banco de Insumos",
  "descripcion_insumo_o_especialidad": "Préstamo solidario de 4 sillas de ruedas, 6 pares de muletas y tensiómetros digitales (sin fármacos controlados).",
  "comuna": "Maipú",
  "direccion": "Avenida 5 de Abril 0260",
  "fecha_horario": "2026-12-20T15:30:00-03:00",
  "cupos_o_stock": 10
}
```

### 7. Caso `403 Forbidden` (otro usuario autenticado intenta editar o eliminar)
Si un segundo usuario autenticado (`vecino_maipu`) envía `PATCH /api/operativos/1/` o `DELETE /api/operativos/1/`:

```json
{
  "detail": "Usted no tiene permiso para realizar esta acción."
}
```

> **Nota sobre Google Cloud y Places API (legacy):**
> Para obtener los 3 centros cercanos reales, el proyecto de Google Cloud debe tener habilitadas tanto **Geocoding API** como **Places API (legacy)** (el endpoint `maps/api/place/nearbysearch/json`). Si la API key no está configurada, excede cuota o Places legacy no está habilitada, **SaludCerca API responde igualmente `201 Created`** sin error 500, conservando la estructura fija de `centros_apoyo_cercanos` con un mensaje informativo.

---

## Despliegue en Render

### 1. Preparar el repositorio Git
Asegúrate de que `build.sh` conserve finales de línea LF y permisos de ejecución en Git:

```powershell
git update-index --chmod=+x build.sh
git push origin main
```

### 2. Crear la base de datos PostgreSQL en Render
1. En el dashboard de Render, selecciona **New > PostgreSQL**.
2. Configura nombre y plan gratuito/deseado, y crea la instancia.
3. En la ficha de la base de datos creada, copia la **Internal Database URL**.

### 3. Crear el Web Service en Render
1. Selecciona **New > Web Service** y conecta tu repositorio de GitHub.
2. Configura los comandos:
   - **Build Command:** `./build.sh`
   - **Start Command:** `gunicorn saludcerca_project.wsgi:application`
3. Agrega las siguientes **Environment Variables**:

| Variable | Valor recomendado |
| :--- | :--- |
| `SECRET_KEY` | Clave aleatoria segura (generada con `get_random_secret_key()`) |
| `DEBUG` | `False` |
| `DATABASE_URL` | *Internal Database URL* copiada desde PostgreSQL de Render |
| `GOOGLE_MAPS_API_KEY` | Tu clave de Google Cloud (opcional; si se omite, funciona en modo degradado) |
| `PYTHON_VERSION` | `3.11.9` |

*(Render inyecta automáticamente `RENDER_EXTERNAL_HOSTNAME`, que `settings.py` agrega a `ALLOWED_HOSTS` y `CSRF_TRUSTED_ORIGINS`.)*

### 4. Verificación post-despliegue
Consulta el endpoint público de salud:

```powershell
Invoke-RestMethod -Uri "https://<tu-servicio>.onrender.com/api/health/"
# Respuesta esperada: status = ok
```

### Errores comunes y solución

| Error en Render | Causa probable | Solución |
| :--- | :--- | :--- |
| `Permission denied: ./build.sh` | `build.sh` no tiene bit ejecutable en Git | Ejecutar `git update-index --chmod=+x build.sh`, hacer commit y push. |
| `/usr/bin/env: 'bash\r': No such file or directory` | `build.sh` se guardó con CRLF en Windows | Verificar `.gitattributes` (`*.sh text eol=lf`), convertir `build.sh` a LF y subir nuevamente. |
| `ImproperlyConfigured: SECRET_KEY` | Falta la variable en Render | Definir `SECRET_KEY` en Environment Variables del Web Service. |
| `DisallowedHost` | Dominio no incluido en `ALLOWED_HOSTS` | Confirmar que `RENDER_EXTERNAL_HOSTNAME` esté presente en Render (o agregar dominio custom). |
| Error SSL al conectar PostgreSQL | Se usó External URL sin SSL o `DEBUG=True` | Usar la **Internal Database URL** y mantener `DEBUG=False` (`ssl_require=True`). |
| `centros` vacío pese a tener API key | Places API (legacy) o facturación deshabilitada en Google Cloud | Habilitar **Geocoding API** y **Places API** en Google Cloud Console; la API sigue guardando normalmente sin lanzar 500. |

---

## Tabla de Cumplimiento de la Pauta

| Requisito de la pauta | Implementación | Archivo(s) |
| :--- | :--- | :--- |
| **Autenticación JWT (SimpleJWT)** | Registro (`validate_password`, email único, `create_user`), login, refresh, access 30m, refresh 1d, `Bearer` | `saludcerca_project/settings.py`, `operativos/serializers.py`, `operativos/api.py`, `operativos/urls.py` |
| **Autorización por objeto (Django Guardian)** | `ObjectPermissionBackend`, `ANONYMOUS_USER_NAME=None`, `assign_perm` en `transaction.atomic()`, `IsOwnerOrReadOnlyGuardian` | `saludcerca_project/settings.py`, `operativos/permissions.py`, `operativos/api.py` |
| **Integración Google Maps (Geocoding + Places)** | `region=cl`, consultas `hospital` + `pharmacy` (`radius=2000`), deduplicación por `place_id`, Haversine top 3, optimización en `PATCH` | `operativos/maps_service.py`, `operativos/api.py` |
| **Tolerancia a fallos y seguridad de logs** | `timeout=5`, captura de excepciones/JSON/estados Google, estructura fija en `centros_apoyo_cercanos`, logs sin URL ni API key | `operativos/maps_service.py`, `operativos/tests.py` |
| **Configuración dual (local / Render)** | `python-dotenv`, `dj-database-url` (`conn_max_age=600`, `ssl_require`), `SECRET_KEY` sin fallback, seguridad HTTPS con `DEBUG=False` | `saludcerca_project/settings.py`, `.env.example` |
| **Estáticos con WhiteNoise** | `WhiteNoiseMiddleware` tras `SecurityMiddleware`, `STATIC_ROOT`, `CompressedManifestStaticFilesStorage` | `saludcerca_project/settings.py` |
| **Dependencias fijadas** | Paquetes compatibles con Django 4.2 LTS verificados con `pip check` | `requirements.txt`, `.python-version` |
| **Script de build Render (LF + ejecutable)** | `set -o errexit`, `pip install`, `collectstatic`, `migrate`, `.gitattributes` con `eol=lf` | `build.sh`, `.gitattributes` |
| **Modelo, filtros, healthcheck y pruebas** | Modelo `Operativo` + admin, filtros `?comuna=`/`?tipo=`, `/api/health/`, 9 escenarios de prueba offline | `operativos/models.py`, `operativos/admin.py`, `operativos/api.py`, `operativos/tests.py` |
