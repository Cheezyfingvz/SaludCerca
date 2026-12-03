"""Comando de Django para poblar la base de datos con operativos iniciales sin duplicar datos."""

from datetime import datetime, timedelta, timezone
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.db import transaction
from guardian.shortcuts import assign_perm

from operativos.models import Operativo

User = get_user_model()


class Command(BaseCommand):
    """Carga usuarios de demostración y 10 operativos iniciales con permisos Guardian."""

    help = 'Carga 10 operativos de ejemplo y usuarios demo si aún no existen en la base de datos.'

    def handle(self, *args, **options):
        tz_cl = timezone(timedelta(hours=-3))

        user_smoke, created_smoke = User.objects.get_or_create(
            username='smoke_user',
            defaults={'email': 'smoke@saludcerca.cl'},
        )
        if created_smoke or not user_smoke.has_usable_password():
            user_smoke.set_password('SmokePassword2026!')
            user_smoke.save()

        user_maipu, created_maipu = User.objects.get_or_create(
            username='junta_maipu',
            defaults={'email': 'contacto@juntamaipu.cl'},
        )
        if created_maipu or not user_maipu.has_usable_password():
            user_maipu.set_password('SaludCerca2026!')
            user_maipu.save()

        seed_data = [
            {
                'organizador': user_smoke,
                'titulo': 'Operativo Oftalmológico Gratuito Plaza de Maipú',
                'tipo': Operativo.TIPO_OPERATIVO_PREVENTIVO,
                'descripcion_insumo_o_especialidad': (
                    'Evaluación visual preventiva, medición de agudeza visual y entrega '
                    'de receta óptica para vecinos y adultos mayores.'
                ),
                'comuna': 'Maipú',
                'direccion': 'Avenida Pajaritos 2077',
                'direccion_formateada': 'Av. Los Pajaritos 2077, Maipú, Región Metropolitana, Chile',
                'latitud': Decimal('-33.510520'),
                'longitud': Decimal('-70.757310'),
                'fecha_horario': datetime(2026, 12, 14, 9, 30, tzinfo=tz_cl),
                'cupos_o_stock': 50,
                'centros_apoyo_cercanos': {
                    'mensaje': 'Se encontraron 3 centros de apoyo cercanos.',
                    'centros': [
                        {'nombre': 'Farmacia Comunal Maipú', 'direccion': 'Av. 5 de Abril 0260, Maipú', 'distancia_m': 210},
                        {'nombre': 'CESFAM Dra. Ana María Juricic', 'direccion': 'Av. Pajaritos 2470, Maipú', 'distancia_m': 480},
                        {'nombre': 'Hospital El Carmen de Maipú', 'direccion': 'Camino a Rinconada 1201, Maipú', 'distancia_m': 1450},
                    ],
                },
            },
            {
                'organizador': user_smoke,
                'titulo': 'Banco Solidario de Sillas de Ruedas y Muletas Cerrillos',
                'tipo': Operativo.TIPO_BANCO_INSUMOS,
                'descripcion_insumo_o_especialidad': (
                    'Préstamo comunitario gratuito de sillas de ruedas plegables, pares de '
                    'muletas axilares y bastones ortopédicos (sin fármacos controlados).'
                ),
                'comuna': 'Cerrillos',
                'direccion': 'Camino a Lonquén 7511',
                'direccion_formateada': 'Cam. a Lonquén 7511, Cerrillos, Región Metropolitana, Chile',
                'latitud': Decimal('-33.498840'),
                'longitud': Decimal('-70.717620'),
                'fecha_horario': datetime(2026, 12, 15, 11, 0, tzinfo=tz_cl),
                'cupos_o_stock': 18,
                'centros_apoyo_cercanos': {
                    'mensaje': 'Se encontraron 3 centros de apoyo cercanos.',
                    'centros': [
                        {'nombre': 'CESFAM Dr. Norman Voullieme', 'direccion': 'Salomón Sack 631, Cerrillos', 'distancia_m': 540},
                        {'nombre': 'Farmacia Popular Cerrillos', 'direccion': 'Av. Pedro Aguirre Cerda 5840, Cerrillos', 'distancia_m': 690},
                        {'nombre': 'SAR Enfermera Sofía Pincheira', 'direccion': 'Av. Las Torres 7590, Cerrillos', 'distancia_m': 1120},
                    ],
                },
            },
            {
                'organizador': user_maipu,
                'titulo': 'Control Dental Preventivo Infantil y Adulto Mayor',
                'tipo': Operativo.TIPO_OPERATIVO_PREVENTIVO,
                'descripcion_insumo_o_especialidad': (
                    'Revisión odontológica preventiva, aplicación de flúor tópico, '
                    'educación de higiene bucal y derivación asistida.'
                ),
                'comuna': 'Puente Alto',
                'direccion': 'Avenida Concha y Toro 1820',
                'direccion_formateada': 'Av. Concha y Toro 1820, Puente Alto, Región Metropolitana, Chile',
                'latitud': Decimal('-33.608710'),
                'longitud': Decimal('-70.576230'),
                'fecha_horario': datetime(2026, 12, 16, 10, 0, tzinfo=tz_cl),
                'cupos_o_stock': 45,
                'centros_apoyo_cercanos': {
                    'mensaje': 'Se encontraron 3 centros de apoyo cercanos.',
                    'centros': [
                        {'nombre': 'Farmacia Solidaria Puente Alto', 'direccion': 'Av. Concha y Toro 1855, Puente Alto', 'distancia_m': 140},
                        {'nombre': 'CESFAM Bernardo Leighton', 'direccion': 'Av. Eyzaguirre 0150, Puente Alto', 'distancia_m': 620},
                        {'nombre': 'Hospital Sótero del Río', 'direccion': 'Av. Concha y Toro 3459, Puente Alto', 'distancia_m': 1680},
                    ],
                },
            },
            {
                'organizador': user_smoke,
                'titulo': 'Banco de Tensiómetros y Oxímetros Vecinales',
                'tipo': Operativo.TIPO_BANCO_INSUMOS,
                'descripcion_insumo_o_especialidad': (
                    'Préstamo quincenal de tensiómetros digitales de brazo, oxímetros '
                    'de pulso y termómetros infrarrojos para monitoreo domiciliario.'
                ),
                'comuna': 'Providencia',
                'direccion': 'Avenida Providencia 1550',
                'direccion_formateada': 'Av. Providencia 1550, Providencia, Región Metropolitana, Chile',
                'latitud': Decimal('-33.428950'),
                'longitud': Decimal('-70.616840'),
                'fecha_horario': datetime(2026, 12, 17, 15, 0, tzinfo=tz_cl),
                'cupos_o_stock': 22,
                'centros_apoyo_cercanos': {
                    'mensaje': 'Se encontraron 3 centros de apoyo cercanos.',
                    'centros': [
                        {'nombre': 'Farmacia Comunitaria Providencia', 'direccion': 'Av. Manuel Montt 101, Providencia', 'distancia_m': 280},
                        {'nombre': 'CESFAM Dr. Hernán Alessandri', 'direccion': 'Los Jesuitas 857, Providencia', 'distancia_m': 640},
                        {'nombre': 'Hospital del Salvador', 'direccion': 'Av. Salvador 364, Providencia', 'distancia_m': 920},
                    ],
                },
            },
            {
                'organizador': user_maipu,
                'titulo': 'Jornada de Toma de Presión y Glicemia Capilar',
                'tipo': Operativo.TIPO_OPERATIVO_PREVENTIVO,
                'descripcion_insumo_o_especialidad': (
                    'Pesquisa preventiva de hipertensión y diabetes con enfermeras '
                    'voluntarias y consejería nutricional comunitaria.'
                ),
                'comuna': 'Santiago',
                'direccion': "Avenida Libertador Bernardo O'Higgins 1449",
                'direccion_formateada': "Av. Libertador Bernardo O'Higgins 1449, Santiago, Región Metropolitana, Chile",
                'latitud': Decimal('-33.445190'),
                'longitud': Decimal('-70.656120'),
                'fecha_horario': datetime(2026, 12, 18, 9, 0, tzinfo=tz_cl),
                'cupos_o_stock': 80,
                'centros_apoyo_cercanos': {
                    'mensaje': 'Se encontraron 3 centros de apoyo cercanos.',
                    'centros': [
                        {'nombre': 'Farmacia Vecinal Santiago Centro', 'direccion': 'San Diego 124, Santiago', 'distancia_m': 310},
                        {'nombre': 'CESFAM Padre Orellana', 'direccion': 'Padre Orellana 1708, Santiago', 'distancia_m': 890},
                        {'nombre': 'Hospital Clínico San Borja Arriarán', 'direccion': 'Av. Santa Rosa 1234, Santiago', 'distancia_m': 1240},
                    ],
                },
            },
            {
                'organizador': user_smoke,
                'titulo': 'Banco de Insumos de Curación y Cuidado Postoperatorio',
                'tipo': Operativo.TIPO_BANCO_INSUMOS,
                'descripcion_insumo_o_especialidad': (
                    'Entrega solidaria de gasas estériles, apósitos hidrocoloides, '
                    'vendas elásticas y suero fisiológico de curación (sin medicamentos controlados).'
                ),
                'comuna': 'Ñuñoa',
                'direccion': 'Avenida Irarrázaval 3550',
                'direccion_formateada': 'Av. Irarrázaval 3550, Ñuñoa, Región Metropolitana, Chile',
                'latitud': Decimal('-33.453910'),
                'longitud': Decimal('-70.596420'),
                'fecha_horario': datetime(2026, 12, 19, 10, 30, tzinfo=tz_cl),
                'cupos_o_stock': 35,
                'centros_apoyo_cercanos': {
                    'mensaje': 'Se encontraron 3 centros de apoyo cercanos.',
                    'centros': [
                        {'nombre': 'Farmacia Comunal de Ñuñoa', 'direccion': 'Av. Irarrázaval 3610, Ñuñoa', 'distancia_m': 120},
                        {'nombre': 'CESFAM Salvador Bustos', 'direccion': 'Av. Grecia 3980, Ñuñoa', 'distancia_m': 780},
                        {'nombre': 'SAPU Rosita Renard', 'direccion': 'Las Encinas 2801, Ñuñoa', 'distancia_m': 1340},
                    ],
                },
            },
            {
                'organizador': user_maipu,
                'titulo': 'Operativo Kinesiológico Respiratorio y Movilidad',
                'tipo': Operativo.TIPO_OPERATIVO_PREVENTIVO,
                'descripcion_insumo_o_especialidad': (
                    'Evaluación kinesiológica funcional, ejercicios guiados de movilidad '
                    'articular y prevención de caídas para personas mayores.'
                ),
                'comuna': 'La Florida',
                'direccion': 'Avenida Vicuña Mackenna Oriente 7255',
                'direccion_formateada': 'Av. Vicuña Mackenna Ote. 7255, La Florida, Región Metropolitana, Chile',
                'latitud': Decimal('-33.522450'),
                'longitud': Decimal('-70.598210'),
                'fecha_horario': datetime(2026, 12, 20, 10, 0, tzinfo=tz_cl),
                'cupos_o_stock': 30,
                'centros_apoyo_cercanos': {
                    'mensaje': 'Se encontraron 3 centros de apoyo cercanos.',
                    'centros': [
                        {'nombre': 'Hospital Dra. Eloísa Díaz de La Florida', 'direccion': 'Froilán Roa 6542, La Florida', 'distancia_m': 420},
                        {'nombre': 'Farmacia Comunitaria La Florida', 'direccion': 'Av. Vicuña Mackenna 7210, La Florida', 'distancia_m': 190},
                        {'nombre': 'CESFAM Bellavista', 'direccion': 'Pudahuel 7100, La Florida', 'distancia_m': 870},
                    ],
                },
            },
            {
                'organizador': user_smoke,
                'titulo': 'Banco de Burritos, Andadores y Cojines Antiescaras',
                'tipo': Operativo.TIPO_BANCO_INSUMOS,
                'descripcion_insumo_o_especialidad': (
                    'Préstamo solidario de andadores con ruedas, barras de apoyo para '
                    'baño y cojines antiescaras para pacientes con movilidad reducida.'
                ),
                'comuna': 'Estación Central',
                'direccion': "Avenida Libertador Bernardo O'Higgins 3920",
                'direccion_formateada': "Av. Libertador Bernardo O'Higgins 3920, Estación Central, Región Metropolitana, Chile",
                'latitud': Decimal('-33.456780'),
                'longitud': Decimal('-70.690150'),
                'fecha_horario': datetime(2026, 12, 21, 14, 0, tzinfo=tz_cl),
                'cupos_o_stock': 14,
                'centros_apoyo_cercanos': {
                    'mensaje': 'Se encontraron 3 centros de apoyo cercanos.',
                    'centros': [
                        {'nombre': 'Farmacia Popular Estación Central', 'direccion': 'Av. Alameda 3950, Estación Central', 'distancia_m': 160},
                        {'nombre': 'CESFAM San José de Chuchunco', 'direccion': 'Coyhaique 6025, Estación Central', 'distancia_m': 740},
                        {'nombre': 'Hospital Clínico Mutual de Seguridad', 'direccion': 'Av. Alameda 4848, Estación Central', 'distancia_m': 1150},
                    ],
                },
            },
            {
                'organizador': user_maipu,
                'titulo': 'Operativo Preventivo de Podología Clínica Vecinal',
                'tipo': Operativo.TIPO_OPERATIVO_PREVENTIVO,
                'descripcion_insumo_o_especialidad': (
                    'Atención podológica preventiva enfocada en cuidado del pie diabético '
                    'y evaluación vascular periférica básica.'
                ),
                'comuna': 'San Bernardo',
                'direccion': 'Avenida Eyzaguirre 450',
                'direccion_formateada': 'Av. Eyzaguirre 450, San Bernardo, Región Metropolitana, Chile',
                'latitud': Decimal('-33.592410'),
                'longitud': Decimal('-70.701280'),
                'fecha_horario': datetime(2026, 12, 22, 9, 30, tzinfo=tz_cl),
                'cupos_o_stock': 40,
                'centros_apoyo_cercanos': {
                    'mensaje': 'Se encontraron 3 centros de apoyo cercanos.',
                    'centros': [
                        {'nombre': 'Farmacia Comunal San Bernardo', 'direccion': 'Arturo Prat 420, San Bernardo', 'distancia_m': 240},
                        {'nombre': 'CESFAM Raúl Cuevas', 'direccion': 'Av. Colón 0740, San Bernardo', 'distancia_m': 590},
                        {'nombre': 'Hospital Parroquial de San Bernardo', 'direccion': "O'Higgins 04, San Bernardo", 'distancia_m': 810},
                    ],
                },
            },
            {
                'organizador': user_smoke,
                'titulo': 'Banco de Insumos Ortopédicos y Férulas Las Condes',
                'tipo': Operativo.TIPO_BANCO_INSUMOS,
                'descripcion_insumo_o_especialidad': (
                    'Préstamo de botas ortopédicas, cabestrillos, muñequeras con férula '
                    'y rodilleras estabilizadoras en buen estado.'
                ),
                'comuna': 'Las Condes',
                'direccion': 'Avenida Apoquindo 4900',
                'direccion_formateada': 'Av. Apoquindo 4900, Las Condes, Región Metropolitana, Chile',
                'latitud': Decimal('-33.412650'),
                'longitud': Decimal('-70.576910'),
                'fecha_horario': datetime(2026, 12, 23, 11, 30, tzinfo=tz_cl),
                'cupos_o_stock': 20,
                'centros_apoyo_cercanos': {
                    'mensaje': 'Se encontraron 3 centros de apoyo cercanos.',
                    'centros': [
                        {'nombre': 'Farmacia Comunal Las Condes', 'direccion': 'Av. Apoquindo 4940, Las Condes', 'distancia_m': 110},
                        {'nombre': 'CESFAM Dr. Aníbal Ariztía', 'direccion': 'Av. Paul Harris Sur 1140, Las Condes', 'distancia_m': 930},
                        {'nombre': 'Clínica Cordillera', 'direccion': 'Av. Alejandro Fleming 7885, Las Condes', 'distancia_m': 1420},
                    ],
                },
            },
        ]

        created_count = 0
        with transaction.atomic():
            for item in seed_data:
                if Operativo.objects.filter(titulo=item['titulo']).exists():
                    continue
                owner = item.pop('organizador')
                op = Operativo.objects.create(organizador=owner, **item)
                assign_perm('change_operativo', owner, op)
                assign_perm('delete_operativo', owner, op)
                created_count += 1

        self.stdout.write(
            self.style.SUCCESS(
                f'Seed completado: {created_count} operativos nuevos (total: {Operativo.objects.count()}).'
            )
        )
