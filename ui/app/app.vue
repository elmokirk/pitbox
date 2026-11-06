<template>
  <UApp :toaster="{ position: 'bottom-right' }">
  <NuxtLoadingIndicator color="var(--sb-signal)" :height="3" />
  <NuxtRouteAnnouncer />
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
  </UApp>
</template>
