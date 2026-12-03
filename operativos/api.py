"""Vistas y ViewSets REST para autenticación, salud del servicio y operativos."""

from django.db import transaction
from guardian.shortcuts import assign_perm
from rest_framework import generics, status, viewsets
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .maps_service import obtener_geolocalizacion_y_centros
from .models import Operativo
from .permissions import IsOwnerOrReadOnlyGuardian
from .serializers import OperativoSerializer, RegisterSerializer


class RegisterView(generics.CreateAPIView):
    """Endpoint público para registrar usuarios organizadores o voluntarios."""

    serializer_class = RegisterSerializer
    permission_classes = [AllowAny]


class HealthCheckView(APIView):
    """Endpoint público de verificación del estado del servicio."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        """Devuelve un estado saludable para monitoreo y verificación post-despliegue."""
        return Response({'status': 'ok'}, status=status.HTTP_200_OK)


class OperativoViewSet(viewsets.ModelViewSet):
    """CRUD de operativos vecinales con geolocalización y permisos por objeto Guardian."""

    serializer_class = OperativoSerializer
    permission_classes = [IsAuthenticated, IsOwnerOrReadOnlyGuardian]

    def get_queryset(self):
        """Retorna operativos con filtros opcionales por comuna y tipo."""
        queryset = Operativo.objects.select_related('organizador').all()
        comuna = self.request.query_params.get('comuna')
        tipo = self.request.query_params.get('tipo')

        if comuna:
            queryset = queryset.filter(comuna__icontains=comuna.strip())
        if tipo:
            queryset = queryset.filter(tipo__icontains=tipo.strip())

        return queryset

    def perform_create(self, serializer):
        """Geolocaliza la dirección, guarda el operativo y asigna permisos Guardian atómicamente."""
        geo = obtener_geolocalizacion_y_centros(
            serializer.validated_data['direccion'],
            serializer.validated_data['comuna'],
        )
        with transaction.atomic():
            operativo = serializer.save(
                organizador=self.request.user,
                latitud=geo['latitud'],
                longitud=geo['longitud'],
                direccion_formateada=geo['direccion_formateada'],
                centros_apoyo_cercanos=geo['centros_apoyo_cercanos'],
            )
            assign_perm('change_operativo', self.request.user, operativo)
            assign_perm('delete_operativo', self.request.user, operativo)

    def perform_update(self, serializer):
        """Reconsulta Google Maps solo si la dirección o la comuna cambiaron respecto al registro."""
        instance = serializer.instance
        nueva_direccion = serializer.validated_data.get('direccion', instance.direccion)
        nueva_comuna = serializer.validated_data.get('comuna', instance.comuna)

        if nueva_direccion != instance.direccion or nueva_comuna != instance.comuna:
            geo = obtener_geolocalizacion_y_centros(nueva_direccion, nueva_comuna)
            serializer.save(
                latitud=geo['latitud'],
                longitud=geo['longitud'],
                direccion_formateada=geo['direccion_formateada'],
                centros_apoyo_cercanos=geo['centros_apoyo_cercanos'],
            )
        else:
            serializer.save()
