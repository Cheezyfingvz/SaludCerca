"""Serializers para registro de usuarios y gestión de operativos de salud."""

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .models import Operativo

User = get_user_model()


class RegisterSerializer(serializers.ModelSerializer):
    """Serializer para registrar nuevos usuarios con validación de contraseña y email único."""

    email = serializers.EmailField(required=True)
    password = serializers.CharField(
        write_only=True,
        required=True,
        style={'input_type': 'password'},
    )
    password2 = serializers.CharField(
        write_only=True,
        required=True,
        style={'input_type': 'password'},
    )

    class Meta:
        model = User
        fields = ('id', 'username', 'email', 'password', 'password2')
        read_only_fields = ('id',)

    def validate_email(self, value):
        """Verifica que el correo electrónico no esté registrado previamente."""
        email_normalizado = value.strip().lower()
        if User.objects.filter(email__iexact=email_normalizado).exists():
            raise serializers.ValidationError(
                'Ya existe un usuario registrado con este correo electrónico.'
            )
        return email_normalizado

    def validate(self, attrs):
        """Comprueba coincidencia de contraseñas y aplica los validadores de Django."""
        if attrs['password'] != attrs['password2']:
            raise serializers.ValidationError(
                {'password2': 'Las contraseñas no coinciden.'}
            )

        usuario_temporal = User(
            username=attrs.get('username', ''),
            email=attrs.get('email', ''),
        )
        try:
            validate_password(attrs['password'], user=usuario_temporal)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({'password': list(exc.messages)})

        return attrs

    def create(self, validated_data):
        """Crea el usuario con contraseña hasheada mediante create_user."""
        validated_data.pop('password2')
        return User.objects.create_user(
            username=validated_data['username'],
            email=validated_data['email'],
            password=validated_data['password'],
        )


class OperativoSerializer(serializers.ModelSerializer):
    """Serializer del modelo Operativo con campos geográficos y autoría de solo lectura."""

    organizador = serializers.CharField(source='organizador.username', read_only=True)

    class Meta:
        model = Operativo
        fields = (
            'id',
            'titulo',
            'tipo',
            'descripcion_insumo_o_especialidad',
            'comuna',
            'direccion',
            'direccion_formateada',
            'latitud',
            'longitud',
            'centros_apoyo_cercanos',
            'fecha_horario',
            'cupos_o_stock',
            'organizador',
            'creado_en',
        )
        read_only_fields = (
            'id',
            'organizador',
            'latitud',
            'longitud',
            'direccion_formateada',
            'centros_apoyo_cercanos',
            'creado_en',
        )
