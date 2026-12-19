import { ACCENT_COLOR } from '@/config/theme';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import { useUpdateStore, grantInstallPermissionAndDownload } from '@/stores/updateStore';
import Feather from '@expo/vector-icons/Feather';
import React, { useEffect, useRef } from 'react';
import { AppState, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

type ModalPhase = 'confirm' | 'permission' | 'downloading' | 'installing' | 'error';

const TITLES: Record<ModalPhase, string> = {
  confirm: 'Actualizar',
  permission: 'Permiso necesario',
  downloading: 'Descargando',
  installing: 'Preparando instalación',
  error: 'No se pudo actualizar',
};

function formatSize(bytes: number): string {
  if (bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${Math.round(bytes / 1024)} KB`;
  return `${mb.toFixed(1)} MB`;
}

interface PhaseContext {
  updateAvailable: string | null;
  progress: { receivedBytes: number; totalBytes: number | null };
  errorMessage: string | null;
  onClose: () => void;
  confirmUpdate: () => Promise<void>;
  beginDownload: () => Promise<void>;
  cancelDownload: () => void;
}

function phaseBody(phase: ModalPhase, ctx: PhaseContext): React.ReactNode {
  if (phase === 'confirm') {
    return (
      <Text className='text-neutral-400 text-sm leading-5'>
        {`Versión ${ctx.updateAvailable} disponible.`}
      </Text>
    );
  }
  if (phase === 'permission') {
    return (
      <>
        <Text className='text-neutral-400 text-sm leading-5'>
          Para instalar actualizaciones, permití que Rokimu instale aplicaciones en los ajustes del sistema.
        </Text>
        <Text className='text-neutral-500 text-xs mt-2'>
          Al volver, la descarga continúa sola.
        </Text>
      </>
    );
  }
  if (phase === 'downloading') {
    const { receivedBytes, totalBytes } = ctx.progress;
    const pct = totalBytes != null && totalBytes > 0 ? Math.min(1, receivedBytes / totalBytes) : null;
    return (
      <>
        <View className='h-1 bg-neutral-800 rounded-full overflow-hidden mt-1'>
          <View
            className='h-full'
            style={{ width: `${(pct ?? 0.03) * 100}%`, backgroundColor: ACCENT_COLOR }}
          />
        </View>
        <Text className='text-neutral-500 text-xs mt-2'>
          {pct != null
            ? `${Math.round(pct * 100)}% · ${formatSize(receivedBytes)}`
            : `${formatSize(receivedBytes)} descargados`}
        </Text>
      </>
    );
  }
  if (phase === 'installing') {
    return (
      <Text className='text-neutral-400 text-sm leading-5'>Abriendo el instalador del sistema…</Text>
    );
  }
  return (
    <Text className='text-neutral-400 text-sm leading-5' numberOfLines={4}>
      {ctx.errorMessage ?? 'Ocurrió un error inesperado.'}
    </Text>
  );
}

function phaseActions(phase: ModalPhase, ctx: PhaseContext): React.ReactNode {
  if (phase === 'confirm') {
    return (
      <View className='flex-row'>
        <AnimatedPressable onPress={ctx.onClose} className='flex-1 py-4 items-center'>
          <Text className='text-sm text-neutral-300'>Cancelar</Text>
        </AnimatedPressable>
        <View className='w-px bg-neutral-800' />
        <AnimatedPressable onPress={() => void ctx.confirmUpdate()} className='flex-1 py-4 items-center'>
          <Text className='text-sm text-accent font-medium'>Actualizar</Text>
        </AnimatedPressable>
      </View>
    );
  }
  if (phase === 'permission') {
    return (
      <View className='flex-row'>
        <AnimatedPressable onPress={ctx.onClose} className='flex-1 py-4 items-center'>
          <Text className='text-sm text-neutral-300'>Cancelar</Text>
        </AnimatedPressable>
        <View className='w-px bg-neutral-800' />
        <AnimatedPressable
          onPress={() => void grantInstallPermissionAndDownload()}
          className='flex-1 py-4 items-center'
        >
          <Text className='text-sm text-accent font-medium'>Abrir ajustes</Text>
        </AnimatedPressable>
      </View>
    );
  }
  if (phase === 'downloading') {
    return (
      <AnimatedPressable onPress={ctx.cancelDownload} className='py-4 items-center'>
        <Text className='text-sm text-neutral-300'>Cancelar</Text>
      </AnimatedPressable>
    );
  }
  if (phase === 'error') {
    return (
      <View className='flex-row'>
        <AnimatedPressable onPress={ctx.onClose} className='flex-1 py-4 items-center'>
          <Text className='text-sm text-neutral-300'>Cerrar</Text>
        </AnimatedPressable>
        <View className='w-px bg-neutral-800' />
        <AnimatedPressable onPress={() => void ctx.beginDownload()} className='flex-1 py-4 items-center'>
          <Text className='text-sm text-accent font-medium'>Reintentar</Text>
        </AnimatedPressable>
      </View>
    );
  }
  return null;
}

export function UpdateModal() {
  const phase = useUpdateStore((s) => s.phase);
  const updateAvailable = useUpdateStore((s) => s.check.data?.updateAvailable ?? null);
  const progress = useUpdateStore((s) => s.progress);
  const errorMessage = useUpdateStore((s) => s.errorMessage);
  const closeUpdate = useUpdateStore((s) => s.closeUpdate);
  const confirmUpdate = useUpdateStore((s) => s.confirmUpdate);
  const beginDownload = useUpdateStore((s) => s.beginDownload);
  const cancelDownload = useUpdateStore((s) => s.cancelDownload);
  const resumeAfterPermission = useUpdateStore((s) => s.resumeAfterPermission);
  const insets = useSafeAreaInsets();

  // After granting permission in system settings, resume automatically.
  // resumeAfterPermission is armed only when the settings screen is actually
  // opened, so an unrelated app switch while this modal is up never starts a
  // download without permission
  const resumeOnReturn = useRef(false);
  useEffect(() => {
    resumeOnReturn.current = resumeAfterPermission;
    if (!resumeAfterPermission) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || !resumeOnReturn.current) return;
      resumeOnReturn.current = false;
      useUpdateStore.setState({ resumeAfterPermission: false });
      void beginDownload();
    });
    return () => sub.remove();
  }, [resumeAfterPermission, beginDownload]);

  if (phase === 'idle' || phase === 'ready') return null;

  // Download and install are not dismissable from the backdrop or the X
  const canDismiss = phase === 'confirm' || phase === 'permission' || phase === 'error';
  const onClose = () => {
    if (canDismiss) closeUpdate();
  };

  const ctx: PhaseContext = {
    updateAvailable,
    progress,
    errorMessage,
    onClose,
    confirmUpdate,
    beginDownload,
    cancelDownload,
  };
  const body = phaseBody(phase, ctx);
  const actions = phaseActions(phase, ctx);

  return (
    <Animated.View
      entering={FadeIn.duration(150)}
      exiting={FadeOut.duration(150)}
      className='absolute inset-0 bg-black/80 justify-end'
      style={{ elevation: 50 }}
    >
      <Pressable className='absolute inset-0' onPress={onClose} disabled={!canDismiss} />
      <View className='bg-neutral-900 rounded-t-xl px-5 pt-5' style={{ paddingBottom: insets.bottom + (actions != null ? 0 : 20) }}>
        <View className='flex-row justify-between items-center mb-3'>
          <Text className='text-white text-xl font-bold'>{TITLES[phase]}</Text>
          {canDismiss ? (
            <Feather name='x' size={20} color='#a3a3a3' onPress={onClose} />
          ) : null}
        </View>
        {body}
        {actions != null ? (
          <View className='mt-5 -mx-5 border-t border-neutral-800'>
            {actions}
          </View>
        ) : (
          <View className='h-5' />
        )}
      </View>
    </Animated.View>
  );
}
