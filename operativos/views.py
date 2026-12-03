"""Vistas web de plantilla para servir la interfaz frontend de SaludCerca."""

from django.views.generic import TemplateView


class FrontendView(TemplateView):
    """Renderiza la aplicación web SPA de SaludCerca conectada a la API REST."""

    template_name = 'operativos/index.html'
