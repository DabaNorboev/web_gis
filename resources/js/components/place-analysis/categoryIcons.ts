import { Baby, BusFront, GraduationCap, Pill, ShoppingBasket, Trees } from '@lucide/vue'
import type { Component } from 'vue'
import type { PoiCategory } from '@/place-analysis'

export const categoryIcons = {
    grocery: ShoppingBasket,
    pharmacy: Pill,
    official_stop: BusFront,
    park: Trees,
    school: GraduationCap,
    kindergarten: Baby,
} satisfies Record<PoiCategory, Component>
