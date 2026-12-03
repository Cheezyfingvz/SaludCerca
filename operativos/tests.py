"""Pruebas automatizadas offline para SaludCerca API (JWT, Guardian y Google Maps)."""

from decimal import Decimal
import os
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import override_settings
from django.urls import reverse
import requests
from rest_framework import status
from rest_framework.test import APITestCase

from .models import Operativo

User = get_user_model()


def _mock_response(payload=None, raise_json_error=False, status_code=200):
    """Crea una respuesta HTTP simulada para mockear requests.get."""
    mock_resp = MagicMock()
    mock_resp.status_code = status_code
    mock_resp.raise_for_status.return_value = None
    if raise_json_error:
        mock_resp.json.side_effect = ValueError('JSON inválido')
    else:
        mock_resp.json.return_value = payload
    return mock_resp


class AuthTests(APITestCase):
    """Pruebas de registro, login y refresh de tokens JWT."""

    def setUp(self):
        self.register_url = reverse('auth-register')
        self.login_url = reverse('auth-login')
        self.refresh_url = reverse('auth-refresh')

    def test_registro_contrasenas_distintas_retorna_400(self):
        payload = {
            'username': 'vecino_cerrillos',
            'email': 'vecino@cerrillos.cl',
            'password': 'PasswordSeguro2026!',
            'password2': 'OtraPassword2026!',
        }
        response = self.client.post(self.register_url, payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_registro_valido_retorna_201_sin_exponer_contrasena(self):
        payload = {
            'username': 'junta_maipu',
            'email': 'contacto@juntamaipu.cl',
            'password': 'PasswordSeguro2026!',
            'password2': 'PasswordSeguro2026!',
        }
        response = self.client.post(self.register_url, payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['username'], 'junta_maipu')
        self.assertEqual(response.data['email'], 'contacto@juntamaipu.cl')
        self.assertNotIn('password', response.data)
        self.assertNotIn('password2', response.data)

    def test_registro_email_duplicado_retorna_400(self):
        User.objects.create_user(
            username='usuario_inicial',
            email='duplicado@saludcerca.cl',
            password='PasswordSeguro2026!',
        )
        payload = {
            'username': 'otro_usuario',
            'email': 'DUPLICADO@saludcerca.cl',
            'password': 'PasswordSeguro2026!',
            'password2': 'PasswordSeguro2026!',
        }
        response = self.client.post(self.register_url, payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_login_y_refresh_retornan_tokens_jwt(self):
        User.objects.create_user(
            username='voluntaria_ana',
            email='ana@saludcerca.cl',
            password='PasswordSeguro2026!',
        )
        login_resp = self.client.post(
            self.login_url,
            {'username': 'voluntaria_ana', 'password': 'PasswordSeguro2026!'},
            format='json',
        )
        self.assertEqual(login_resp.status_code, status.HTTP_200_OK)
        self.assertIn('access', login_resp.data)
        self.assertIn('refresh', login_resp.data)

        refresh_resp = self.client.post(
            self.refresh_url,
            {'refresh': login_resp.data['refresh']},
            format='json',
        )
        self.assertEqual(refresh_resp.status_code, status.HTTP_200_OK)
        self.assertIn('access', refresh_resp.data)


class OperativoApiTests(APITestCase):
    """Pruebas de permisos Guardian, seguridad de acceso e integración con Google Maps."""

    def setUp(self):
        self.operativos_url = reverse('operativo-list')
        self.health_url = reverse('health-check')
        self.owner = User.objects.create_user(
            username='organizador_uno',
            email='org1@saludcerca.cl',
            password='PasswordSeguro2026!',
        )
        self.other_user = User.objects.create_user(
            username='vecino_dos',
            email='vecino2@saludcerca.cl',
            password='PasswordSeguro2026!',
        )
        self.payload_base = {
            'titulo': 'Operativo toma de presión arterial',
            'tipo': Operativo.TIPO_OPERATIVO_PREVENTIVO,
            'descripcion_insumo_o_especialidad': 'Control de presión y orientación en enfermería.',
            'comuna': 'Cerrillos',
            'direccion': 'Av. Pedro Aguirre Cerda 5840',
            'fecha_horario': '2026-12-15T10:00:00-03:00',
            'cupos_o_stock': 40,
        }

    def _autenticar(self, user):
        """Autentica al cliente de pruebas obteniendo un Bearer token real via login."""
        resp = self.client.post(
            reverse('auth-login'),
            {'username': user.username, 'password': 'PasswordSeguro2026!'},
            format='json',
        )
        token = resp.data['access']
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')

    def test_acceso_sin_token_y_healthcheck_publico(self):
        resp_operativos = self.client.get(self.operativos_url)
        self.assertEqual(resp_operativos.status_code, status.HTTP_401_UNAUTHORIZED)

        resp_health = self.client.get(self.health_url)
        self.assertEqual(resp_health.status_code, status.HTTP_200_OK)
        self.assertEqual(resp_health.data, {'status': 'ok'})

    @patch.dict(os.environ, {'GOOGLE_MAPS_API_KEY': ''}, clear=False)
    def test_crear_operativo_sin_api_key_retorna_201_con_estructura_fija(self):
        self._autenticar(self.owner)
        response = self.client.post(self.operativos_url, self.payload_base, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertIsNone(response.data['latitud'])
        self.assertIsNone(response.data['longitud'])
        self.assertEqual(response.data['organizador'], self.owner.username)
        centros_info = response.data['centros_apoyo_cercanos']
        self.assertIn('mensaje', centros_info)
        self.assertTrue(len(centros_info['mensaje']) > 0)
        self.assertEqual(centros_info['centros'], [])

    @patch.dict(os.environ, {'GOOGLE_MAPS_API_KEY': ''}, clear=False)
    def test_permisos_guardian_creador_y_terceros(self):
        self._autenticar(self.owner)
        create_resp = self.client.post(self.operativos_url, self.payload_base, format='json')
        self.assertEqual(create_resp.status_code, status.HTTP_201_CREATED)

        operativo = Operativo.objects.get(pk=create_resp.data['id'])
        self.assertTrue(self.owner.has_perm('operativos.change_operativo', operativo))
        self.assertTrue(self.owner.has_perm('operativos.delete_operativo', operativo))
        self.assertFalse(self.other_user.has_perm('operativos.change_operativo', operativo))
        self.assertFalse(self.other_user.has_perm('operativos.delete_operativo', operativo))

        detail_url = reverse('operativo-detail', kwargs={'pk': operativo.pk})

        self._autenticar(self.other_user)
        get_resp = self.client.get(detail_url)
        self.assertEqual(get_resp.status_code, status.HTTP_200_OK)

        put_resp = self.client.put(detail_url, self.payload_base, format='json')
        self.assertEqual(put_resp.status_code, status.HTTP_403_FORBIDDEN)

        patch_resp = self.client.patch(detail_url, {'cupos_o_stock': 10}, format='json')
        self.assertEqual(patch_resp.status_code, status.HTTP_403_FORBIDDEN)

        delete_resp = self.client.delete(detail_url)
        self.assertEqual(delete_resp.status_code, status.HTTP_403_FORBIDDEN)

        self._autenticar(self.owner)
        owner_delete = self.client.delete(detail_url)
        self.assertEqual(owner_delete.status_code, status.HTTP_204_NO_CONTENT)

    @patch.dict(os.environ, {'GOOGLE_MAPS_API_KEY': 'fake-api-key-test'}, clear=False)
    @patch('operativos.maps_service.requests.get')
    def test_google_mockeado_guarda_coordenadas_y_top_3_sin_duplicados(self, mock_get):
        geocode_payload = {
            'status': 'OK',
            'results': [
                {
                    'formatted_address': 'Av. Pedro Aguirre Cerda 5840, Cerrillos, Región Metropolitana, Chile',
                    'geometry': {'location': {'lat': -33.4951234, 'lng': -70.7134567}},
                }
            ],
        }
        hospitals_payload = {
            'status': 'OK',
            'results': [
                {
                    'place_id': 'place_lejos',
                    'name': 'Hospital Lejano',
                    'vicinity': 'Calle Lejana 999',
                    'geometry': {'location': {'lat': -33.510000, 'lng': -70.713457}},
                },
                {
                    'place_id': 'place_dup',
                    'name': 'CESFAM Cerrillos',
                    'vicinity': 'Las Orquídeas 120',
                    'geometry': {'location': {'lat': -33.496000, 'lng': -70.713457}},
                },
            ],
        }
        pharmacies_payload = {
            'status': 'OK',
            'results': [
                {
                    'place_id': 'place_dup',
                    'name': 'CESFAM Cerrillos (duplicado)',
                    'vicinity': 'Las Orquídeas 120',
                    'geometry': {'location': {'lat': -33.496000, 'lng': -70.713457}},
                },
                {
                    'place_id': 'place_muy_cerca',
                    'name': 'Farmacia Vecinal',
                    'vicinity': 'Av. Pedro Aguirre Cerda 5850',
                    'geometry': {'location': {'lat': -33.495300, 'lng': -70.713457}},
                },
                {
                    'place_id': 'place_media',
                    'name': 'Farmacia Comunal',
                    'vicinity': 'Camino a Lonquén 400',
                    'geometry': {'location': {'lat': -33.499000, 'lng': -70.713457}},
                },
            ],
        }
        mock_get.side_effect = [
            _mock_response(geocode_payload),
            _mock_response(hospitals_payload),
            _mock_response(pharmacies_payload),
        ]

        self._autenticar(self.owner)
        response = self.client.post(self.operativos_url, self.payload_base, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        operativo = Operativo.objects.get(pk=response.data['id'])
        self.assertEqual(operativo.latitud, Decimal('-33.495123'))
        self.assertEqual(operativo.longitud, Decimal('-70.713457'))
        self.assertIn('Cerrillos', operativo.direccion_formateada)

        centros = operativo.centros_apoyo_cercanos['centros']
        self.assertEqual(len(centros), 3)
        nombres = [c['nombre'] for c in centros]
        self.assertEqual(nombres, ['Farmacia Vecinal', 'CESFAM Cerrillos', 'Farmacia Comunal'])
        distancias = [c['distancia_m'] for c in centros]
        self.assertEqual(distancias, sorted(distancias))
        self.assertEqual(mock_get.call_count, 3)

    @patch.dict(os.environ, {'GOOGLE_MAPS_API_KEY': 'fake-api-key-test'}, clear=False)
    @patch('operativos.maps_service.requests.get')
    def test_google_fallos_timeout_cuota_denegado_y_json_invalido_siempre_201(self, mock_get):
        self._autenticar(self.owner)

        escenarios = [
            ('timeout', requests.exceptions.Timeout('Tiempo agotado')),
            ('over_query_limit', _mock_response({'status': 'OVER_QUERY_LIMIT'})),
            ('request_denied', _mock_response({'status': 'REQUEST_DENIED'})),
            ('invalid_json', _mock_response(raise_json_error=True)),
        ]

        for nombre, efecto in escenarios:
            with self.subTest(escenario=nombre):
                mock_get.reset_mock()
                if isinstance(efecto, Exception):
                    mock_get.side_effect = efecto
                else:
                    mock_get.side_effect = None
                    mock_get.return_value = efecto

                response = self.client.post(
                    self.operativos_url,
                    {**self.payload_base, 'titulo': f'Operativo {nombre}'},
                    format='json',
                )
                self.assertEqual(response.status_code, status.HTTP_201_CREATED)
                self.assertIsNone(response.data['latitud'])
                self.assertIsNone(response.data['longitud'])
                self.assertEqual(response.data['centros_apoyo_cercanos']['centros'], [])
                self.assertTrue(response.data['centros_apoyo_cercanos']['mensaje'])

    @patch.dict(os.environ, {'GOOGLE_MAPS_API_KEY': 'fake-api-key-test'}, clear=False)
    @patch('operativos.maps_service.requests.get')
    def test_geocoding_ok_pero_places_falla_conserva_coordenadas(self, mock_get):
        geocode_ok = {
            'status': 'OK',
            'results': [
                {
                    'formatted_address': 'Av. Pajaritos 2077, Maipú, Chile',
                    'geometry': {'location': {'lat': -33.511234, 'lng': -70.756789}},
                }
            ],
        }
        mock_get.side_effect = [
            _mock_response(geocode_ok),
            _mock_response({'status': 'REQUEST_DENIED'}),
            _mock_response({'status': 'REQUEST_DENIED'}),
        ]

        self._autenticar(self.owner)
        response = self.client.post(
            self.operativos_url,
            {**self.payload_base, 'comuna': 'Maipú', 'direccion': 'Av. Pajaritos 2077'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['latitud'], '-33.511234')
        self.assertEqual(response.data['longitud'], '-70.756789')
        self.assertEqual(response.data['centros_apoyo_cercanos']['centros'], [])
        self.assertIn('Coordenadas guardadas', response.data['centros_apoyo_cercanos']['mensaje'])

    @patch.dict(os.environ, {'GOOGLE_MAPS_API_KEY': 'fake-api-key-test'}, clear=False)
    @patch('operativos.maps_service.requests.get')
    def test_patch_sin_cambio_ubicacion_no_llama_google_y_cambio_direccion_si(self, mock_get):
        geocode_ok = {
            'status': 'OK',
            'results': [
                {
                    'formatted_address': 'Dirección inicial, Cerrillos, Chile',
                    'geometry': {'location': {'lat': -33.495000, 'lng': -70.713000}},
                }
            ],
        }
        places_empty = {'status': 'ZERO_RESULTS', 'results': []}
        mock_get.side_effect = [
            _mock_response(geocode_ok),
            _mock_response(places_empty),
            _mock_response(places_empty),
        ]

        self._autenticar(self.owner)
        create_resp = self.client.post(self.operativos_url, self.payload_base, format='json')
        self.assertEqual(create_resp.status_code, status.HTTP_201_CREATED)
        detail_url = reverse('operativo-detail', kwargs={'pk': create_resp.data['id']})

        mock_get.reset_mock()
        patch_cupos = self.client.patch(detail_url, {'cupos_o_stock': 55}, format='json')
        self.assertEqual(patch_cupos.status_code, status.HTTP_200_OK)
        self.assertEqual(patch_cupos.data['cupos_o_stock'], 55)
        mock_get.assert_not_called()

        mock_get.side_effect = [
            _mock_response(
                {
                    'status': 'OK',
                    'results': [
                        {
                            'formatted_address': 'Av. 5 de Abril 0260, Maipú, Chile',
                            'geometry': {'location': {'lat': -33.510500, 'lng': -70.757500}},
                        }
                    ],
                }
            ),
            _mock_response(places_empty),
            _mock_response(places_empty),
        ]
        patch_dir = self.client.patch(
            detail_url,
            {'direccion': 'Av. 5 de Abril 0260', 'comuna': 'Maipú'},
            format='json',
        )
        self.assertEqual(patch_dir.status_code, status.HTTP_200_OK)
        self.assertEqual(mock_get.call_count, 3)
        self.assertEqual(patch_dir.data['latitud'], '-33.510500')

    @patch.dict(os.environ, {'GOOGLE_MAPS_API_KEY': 'SUPER-SECRET-KEY-9999'}, clear=False)
    @patch('operativos.maps_service.requests.get')
    def test_logs_de_fallo_nunca_exponen_api_key(self, mock_get):
        fake_key = 'SUPER-SECRET-KEY-9999'
        mock_get.side_effect = requests.exceptions.ConnectionError(
            f'Fallo de conexión hacia https://maps.googleapis.com/maps/api/geocode/json?key={fake_key}'
        )

        self._autenticar(self.owner)
        with self.assertLogs('operativos.maps_service', level='WARNING') as captured_logs:
            response = self.client.post(self.operativos_url, self.payload_base, format='json')

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        joined_logs = '\n'.join(captured_logs.output)
        self.assertIn('ConnectionError', joined_logs)
        self.assertNotIn(fake_key, joined_logs)
        self.assertNotIn('maps.googleapis.com', joined_logs)

    @patch.dict(os.environ, {'GOOGLE_MAPS_API_KEY': ''}, clear=False)
    def test_filtros_por_comuna_y_tipo(self):
        self._autenticar(self.owner)
        self.client.post(self.operativos_url, self.payload_base, format='json')
        self.client.post(
            self.operativos_url,
            {
                **self.payload_base,
                'titulo': 'Banco de muletas y sillas de ruedas',
                'tipo': Operativo.TIPO_BANCO_INSUMOS,
                'comuna': 'Maipú',
                'direccion': 'Av. Pajaritos 2077',
            },
            format='json',
        )

        resp_comuna = self.client.get(f'{self.operativos_url}?comuna=Maipú')
        self.assertEqual(resp_comuna.status_code, status.HTTP_200_OK)
        self.assertEqual(resp_comuna.data['count'], 1)
        self.assertEqual(resp_comuna.data['results'][0]['comuna'], 'Maipú')

        resp_tipo = self.client.get(f'{self.operativos_url}?tipo=Banco')
        self.assertEqual(resp_tipo.status_code, status.HTTP_200_OK)
        self.assertEqual(resp_tipo.data['count'], 1)
        self.assertEqual(resp_tipo.data['results'][0]['tipo'], Operativo.TIPO_BANCO_INSUMOS)


@override_settings(
    STORAGES={
        'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
        'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
    }
)
class FrontendViewTests(APITestCase):
    """Verifica que la interfaz web en la raíz se renderice correctamente."""

    def test_frontend_root_retorna_200_y_carga_activos(self):
        response = self.client.get(reverse('frontend'))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertContains(response, 'SaludCerca')
        self.assertContains(response, 'operativos/js/app.js')
        self.assertContains(response, 'operativos/css/styles.css')

