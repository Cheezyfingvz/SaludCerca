"""Registro de modelos en el panel de administración de Django."""

from django.contrib import admin

from .models import Operativo


@admin.register(Operativo)
class OperativoAdmin(admin.ModelAdmin):
    """Configuración del panel administrativo para gestionar operativos."""

    list_display = (
        'id',
        'titulo',
        'tipo',
        'comuna',
        'fecha_horario',
        'cupos_o_stock',
        'organizador',
        'creado_en',
    )
    list_filter = ('tipo', 'comuna', 'creado_en')
    search_fields = ('titulo', 'comuna', 'direccion', 'descripcion_insumo_o_especialidad')
    readonly_fields = (
        'organizador',
        'direccion_formateada',
        'latitud',
        'longitud',
        'centros_apoyo_cercanos',
        'creado_en',
    )
