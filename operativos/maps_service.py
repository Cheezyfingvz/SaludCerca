"""Servicio desacoplado de geolocalización y búsqueda de centros cercanos con Google Maps."""

from decimal import Decimal, InvalidOperation
import logging
import math
import os

import requests

logger = logging.getLogger(__name__)

GEOCODE_URL = 'https://maps.googleapis.com/maps/api/geocode/json'
NEARBY_SEARCH_URL = 'https://maps.googleapis.com/maps/api/place/nearbysearch/json'
REQUEST_TIMEOUT = 5
NEARBY_RADIUS_M = 2000
MAX_CENTROS = 3
RADIO_TIERRA_M = 6371000


def calcular_distancia_haversine_m(lat1, lng1, lat2, lng2):
    """Calcula la distancia geodésica en metros entre dos coordenadas usando Haversine."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lng2 - lng1)

    a = (
        math.sin(delta_phi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(delta_lambda / 2) ** 2
    )
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return int(round(RADIO_TIERRA_M * c))


def _estructura_centros(mensaje, centros=None):
    """Construye la estructura fija garantizada para el campo centros_apoyo_cercanos."""
    return {
        'mensaje': mensaje,
        'centros': centros if centros is not None else [],
    }


def _consultar_google_json(url, params, servicio):
    """Realiza un GET seguro con timeout y captura fallos sin registrar URL ni credenciales."""
    try:
        response = requests.get(url, params=params, timeout=REQUEST_TIMEOUT)
        response.raise_for_status()
        data = response.json()
        if not isinstance(data, dict):
            logger.warning(
                'Respuesta JSON inesperada desde Google %s: tipo=%s',
                servicio,
                type(data).__name__,
            )
            return None
        return data
    except (requests.RequestException, ValueError) as exc:
        logger.warning(
            'Error al consultar Google %s: excepcion=%s',
            servicio,
            type(exc).__name__,
        )
        return None


def _geocodificar(direccion, comuna, api_key):
    """Geocodifica una dirección en Chile y retorna (latitud, longitud, direccion_formateada, error)."""
    consulta = f'{direccion}, {comuna}, Chile'
    params = {
        'address': consulta,
        'region': 'cl',
        'key': api_key,
    }
    data = _consultar_google_json(GEOCODE_URL, params, 'Geocoding')
    if data is None:
        return None, None, '', 'Servicio de geolocalización no disponible en este momento.'

    status = data.get('status')
    if status == 'ZERO_RESULTS':
        return None, None, '', 'No se encontraron coordenadas para la dirección indicada.'

    if status != 'OK':
        logger.warning('Google Geocoding respondió con estado no exitoso: status=%s', status)
        return None, None, '', 'Servicio de geolocalización no disponible en este momento.'

    try:
        resultados = data['results']
        primer_resultado = resultados[0]
        ubicacion = primer_resultado['geometry']['location']
        lat_float = float(ubicacion['lat'])
        lng_float = float(ubicacion['lng'])
        latitud = Decimal(str(round(lat_float, 6)))
        longitud = Decimal(str(round(lng_float, 6)))
        direccion_formateada = str(primer_resultado.get('formatted_address', ''))
        return latitud, longitud, direccion_formateada, None
    except (KeyError, IndexError, TypeError, ValueError, InvalidOperation) as exc:
        logger.warning(
            'Error al parsear respuesta de Google Geocoding: excepcion=%s',
            type(exc).__name__,
        )
        return None, None, '', 'Servicio de geolocalización devolvió datos incompletos.'


def _buscar_centros_cercanos(latitud, longitud, api_key):
    """Consulta hospitales y farmacias en 2 km, deduplica por place_id y retorna los 3 más cercanos."""
    lat_origen = float(latitud)
    lng_origen = float(longitud)
    centros_por_id = {}
    hubo_error = False

    for tipo in ('hospital', 'pharmacy'):
        params = {
            'location': f'{lat_origen},{lng_origen}',
            'radius': NEARBY_RADIUS_M,
            'type': tipo,
            'key': api_key,
        }
        data = _consultar_google_json(NEARBY_SEARCH_URL, params, f'Places-{tipo}')
        if data is None:
            hubo_error = True
            continue

        status = data.get('status')
        if status == 'ZERO_RESULTS':
            continue

        if status != 'OK':
            logger.warning(
                'Google Places (%s) respondió con estado no exitoso: status=%s',
                tipo,
                status,
            )
            hubo_error = True
            continue

        resultados = data.get('results')
        if not isinstance(resultados, list):
            logger.warning(
                'Google Places (%s) devolvió formato inválido en results.',
                tipo,
            )
            hubo_error = True
            continue

        for lugar in resultados:
            try:
                place_id = lugar['place_id']
                if place_id in centros_por_id:
                    continue
                loc = lugar['geometry']['location']
                dist_m = calcular_distancia_haversine_m(
                    lat_origen,
                    lng_origen,
                    float(loc['lat']),
                    float(loc['lng']),
                )
                centros_por_id[place_id] = {
                    'nombre': str(lugar.get('name', 'Centro sin nombre')),
                    'direccion': str(
                        lugar.get('vicinity') or lugar.get('formatted_address') or ''
                    ),
                    'distancia_m': dist_m,
                }
            except (KeyError, TypeError, ValueError) as exc:
                logger.warning(
                    'Elemento inválido omitido en Google Places (%s): excepcion=%s',
                    tipo,
                    type(exc).__name__,
                )
                continue

    if not centros_por_id:
        if hubo_error:
            return _estructura_centros(
                'Coordenadas guardadas, pero no fue posible consultar centros de salud cercanos.'
            )
        return _estructura_centros(
            'No se encontraron centros de salud o farmacias cercanos en un radio de 2 km.'
        )

    ordenados = sorted(centros_por_id.values(), key=lambda c: c['distancia_m'])[:MAX_CENTROS]
    return _estructura_centros(
        f'Se encontraron {len(ordenados)} centros de apoyo cercanos.',
        ordenados,
    )


def obtener_geolocalizacion_y_centros(direccion, comuna):
    """Orquesta geocodificación y búsqueda de centros de respaldo con tolerancia total a fallos."""
    api_key = (os.getenv('GOOGLE_MAPS_API_KEY') or '').strip()
    if not api_key:
        return {
            'latitud': None,
            'longitud': None,
            'direccion_formateada': '',
            'centros_apoyo_cercanos': _estructura_centros(
                'Servicio de geolocalización no disponible (GOOGLE_MAPS_API_KEY no configurada).'
            ),
        }

    latitud, longitud, direccion_formateada, error_geo = _geocodificar(
        direccion,
        comuna,
        api_key,
    )
    if error_geo is not None:
        return {
            'latitud': None,
            'longitud': None,
            'direccion_formateada': '',
            'centros_apoyo_cercanos': _estructura_centros(error_geo),
        }

    centros = _buscar_centros_cercanos(latitud, longitud, api_key)
    return {
        'latitud': latitud,
        'longitud': longitud,
        'direccion_formateada': direccion_formateada,
        'centros_apoyo_cercanos': centros,
    }
