"""Rutas de la API para autenticación JWT, healthcheck y operativos."""

from django.urls import include, path
from rest_framework.routers import DefaultRouter
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from .api import HealthCheckView, OperativoViewSet, RegisterView

router = DefaultRouter()
router.register(r'operativos', OperativoViewSet, basename='operativo')

urlpatterns = [
    path('auth/register/', RegisterView.as_view(), name='auth-register'),
    path('auth/login/', TokenObtainPairView.as_view(), name='auth-login'),
    path('auth/refresh/', TokenRefreshView.as_view(), name='auth-refresh'),
    path('health/', HealthCheckView.as_view(), name='health-check'),
    path('', include(router.urls)),
]
