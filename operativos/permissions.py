"""Permisos personalizados a nivel de objeto respaldados por django-guardian."""

from rest_framework import permissions


class IsOwnerOrReadOnlyGuardian(permissions.BasePermission):
    """Permite lectura a usuarios autenticados y escritura según permisos Guardian del objeto."""

    def has_permission(self, request, view):
        """Exige autenticación para acceder al recurso."""
        return bool(request.user and request.user.is_authenticated)

    def has_object_permission(self, request, view, obj):
        """Valida permisos por objeto para PUT, PATCH y DELETE; lectura libre para autenticados."""
        if not (request.user and request.user.is_authenticated):
            return False

        if request.method in permissions.SAFE_METHODS:
            return True

        if request.method in ('PUT', 'PATCH'):
            return request.user.has_perm('operativos.change_operativo', obj)

        if request.method == 'DELETE':
            return request.user.has_perm('operativos.delete_operativo', obj)

        return False
