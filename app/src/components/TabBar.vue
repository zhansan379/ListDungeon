<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { TAB_ITEMS, type TabKey, useTabNavStore } from '@/stores/tabNav';

const tabNav = useTabNavStore();
const activeKey = computed(() => tabNav.activeKey);
const indicatorIndex = computed(() => tabNav.indicatorIndex);

function hideNativeTabBar(): void {
  try {
    uni.hideTabBar({ animation: false, fail: () => undefined });
  } catch {
    // 非 tab 页或平台不支持时忽略
  }
}

onMounted(() => {
  hideNativeTabBar();
  setTimeout(hideNativeTabBar, 120);
});

function go(key: TabKey): void {
  tabNav.go(key);
}
</script>

<template>
  <view class="tabbar-shell">
    <view class="tabbar-pill">
      <view class="tabbar-track">
        <view
          class="tabbar-indicator"
          :style="{ left: `${(indicatorIndex + 0.5) * 25}%` }"
        />
        <view
          v-for="tab in TAB_ITEMS"
          :key="tab.key"
          class="tabbar-item"
          :class="{ 'is-active': activeKey === tab.key }"
          @click="go(tab.key)"
        >
          <view class="tabbar-icon" :class="`icon-${tab.key}`" />
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.tabbar-shell {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 60;
  display: flex;
  justify-content: center;
  padding-bottom: calc(10px + env(safe-area-inset-bottom));
  pointer-events: none;
}

.tabbar-pill {
  display: flex;
  align-items: center;
  width: 80%;
  max-width: 520px;
  height: 66px;
  padding: 0 10px;
  background-color: var(--ld-nav-bg);
  border: 1px solid var(--ld-nav-border);
  border-radius: 999px;
  pointer-events: auto;
}

.tabbar-track {
  position: relative;
  display: flex;
  flex: 1;
  align-items: center;
  height: 100%;
}

.tabbar-indicator {
  position: absolute;
  top: 50%;
  z-index: 1;
  width: 52px;
  height: 52px;
  transform: translate(-50%, -50%);
  background-color: var(--ld-nav-active-bg);
  border-radius: 999px;
}

.tabbar-item {
  position: relative;
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  height: 58px;
}

.tabbar-item::before {
  content: '';
  position: absolute;
  z-index: 0;
  width: 52px;
  height: 52px;
  background-color: var(--ld-nav-item-bg);
  border-radius: 999px;
}

.tabbar-icon {
  position: relative;
  z-index: 2;
  width: 26px;
  height: 26px;
  background-color: var(--ld-nav-icon);
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  -webkit-mask-position: center;
  mask-position: center;
  -webkit-mask-size: contain;
  mask-size: contain;
  transition: transform 0.2s ease;
}

.tabbar-item.is-active .tabbar-icon {
  background-color: var(--ld-nav-active-icon);
  transform: scale(1.06);
}

.tabbar-item:active .tabbar-icon {
  transform: scale(0.9);
}

.icon-quest {
  -webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='5' y='3.5' width='14' height='17' rx='2.5'/%3E%3Cpath d='M8.5 8.5h7M8.5 12h7M8.5 15.5h4'/%3E%3C/svg%3E");
  mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='5' y='3.5' width='14' height='17' rx='2.5'/%3E%3Cpath d='M8.5 8.5h7M8.5 12h7M8.5 15.5h4'/%3E%3C/svg%3E");
}

.icon-skill {
  -webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 5.5A2.5 2.5 0 0 1 6.5 3H20v14H6.5A2.5 2.5 0 0 0 4 19.5z'/%3E%3Cpath d='M4 19.5V5.5'/%3E%3Cpath d='M8 7.5h8'/%3E%3C/svg%3E");
  mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 5.5A2.5 2.5 0 0 1 6.5 3H20v14H6.5A2.5 2.5 0 0 0 4 19.5z'/%3E%3Cpath d='M4 19.5V5.5'/%3E%3Cpath d='M8 7.5h8'/%3E%3C/svg%3E");
}

.icon-growth {
  -webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 20v-8M12 20V4M18 20v-5'/%3E%3C/svg%3E");
  mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 20v-8M12 20V4M18 20v-5'/%3E%3C/svg%3E");
}

.icon-profile {
  -webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z'/%3E%3Ccircle cx='12' cy='12' r='3'/%3E%3C/svg%3E");
  mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z'/%3E%3Ccircle cx='12' cy='12' r='3'/%3E%3C/svg%3E");
}
</style>
