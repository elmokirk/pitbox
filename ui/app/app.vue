<template>
  <UApp :toaster="{ position: 'bottom-right', ui: { base: 'data-[state=open]:animate-none' } }">
  <NuxtLoadingIndicator color="var(--sb-signal)" :height="3" />
  <NuxtRouteAnnouncer />
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
  </UApp>
</template>
