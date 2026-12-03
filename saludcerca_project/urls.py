"""Enrutamiento raíz del proyecto SaludCerca API y su interfaz web."""

from django.contrib import admin
from django.urls import include, path

from operativos.views import FrontendView

urlpatterns = [
    path('', FrontendView.as_view(), name='frontend'),
    path('admin/', admin.site.urls),
    path('api/', include('operativos.urls')),
]
