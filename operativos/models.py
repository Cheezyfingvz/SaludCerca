"""Modelos de dominio para operativos de salud y bancos solidarios de insumos."""

from django.conf import settings
from django.db import models


class Operativo(models.Model):
    """Representa un operativo preventivo vecinal o un banco solidario de insumos médicos."""

    TIPO_OPERATIVO_PREVENTIVO = 'Operativo Preventivo'
    TIPO_BANCO_INSUMOS = 'Banco de Insumos'
    TIPO_CHOICES = [
        (TIPO_OPERATIVO_PREVENTIVO, 'Operativo Preventivo'),
        (TIPO_BANCO_INSUMOS, 'Banco de Insumos'),
    ]

    titulo = models.CharField(max_length=200)
    tipo = models.CharField(max_length=30, choices=TIPO_CHOICES)
    descripcion_insumo_o_especialidad = models.TextField()
    comuna = models.CharField(max_length=100)
    direccion = models.CharField(max_length=255)
    direccion_formateada = models.CharField(max_length=255, blank=True, default='')
    latitud = models.DecimalField(
        max_digits=9,
        decimal_places=6,
        null=True,
        blank=True,
    )
    longitud = models.DecimalField(
        max_digits=9,
        decimal_places=6,
        null=True,
        blank=True,
    )
    centros_apoyo_cercanos = models.JSONField(default=dict, blank=True)
    fecha_horario = models.DateTimeField()
    cupos_o_stock = models.PositiveIntegerField()
    organizador = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        editable=False,
        related_name='operativos',
    )
    creado_en = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-creado_en']
        verbose_name = 'Operativo'
        verbose_name_plural = 'Operativos'

    def __str__(self):
        return f'{self.titulo} ({self.comuna})'
