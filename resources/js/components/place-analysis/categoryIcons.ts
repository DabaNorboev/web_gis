import { Files, BookOpen, Dumbbell, Hospital, Landmark, Mail, Palette, Smile, Utensils, Baby, BusFront, GraduationCap, Pill, ShoppingBasket, Trees } from '@lucide/vue'
import type { Component } from 'vue'
import type { PoiCategory } from '@/place-analysis'

export const categoryIcons = {
    grocery: ShoppingBasket,
    pharmacy: Pill,
    official_stop: BusFront,
    park: Trees,
    school: GraduationCap,
    kindergarten: Baby,
    post_office: Mail,
    mfc: Files,
    library: BookOpen,
    playground: Smile,
    food: Utensils,
    finance: Landmark,
    medical: Hospital,
    sport: Dumbbell,
    culture: Palette,
} satisfies Record<PoiCategory, Component>
