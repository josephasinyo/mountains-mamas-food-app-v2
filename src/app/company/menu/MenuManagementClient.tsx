'use client';

import React, { useState, useEffect, useTransition } from 'react';
import { createPortal } from 'react-dom';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { UtensilsCrossed, Search, CheckCircle2, Info, Loader2, LayoutGrid, List, ChevronLeft, ChevronRight, ArrowUp, ArrowDown, Printer, Plus, Pencil, Trash2, Upload, X } from 'lucide-react';
import {
    Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
    Dialog, DialogContent, DialogHeader, DialogTitle,
    DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import AllergenPicker from '@/components/allergens/AllergenPicker';
import RichTextEditor from '@/components/ui/RichTextEditor';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import {
    toggleMenuSelection, updateMenuSortOrder,
    createCompanySpecialtyMeal, updateCompanySpecialtyMeal, deleteCompanySpecialtyMeal
} from '../actions';
import { toast } from 'sonner';
import { motion } from 'framer-motion';
import FormattedText from '@/components/ui/FormattedText';

interface MenuManagementClientProps {
    initialData: any;
}

export default function MenuManagementClient({ initialData }: MenuManagementClientProps) {
    const { meals, selections, config } = initialData;
    const canSelfEdit = Boolean(config?.use_custom_menu && config?.allow_company_menu_editing);
    const allowedMealTypes: string[] = (config?.allowed_meal_types && config.allowed_meal_types.length > 0)
        ? config.allowed_meal_types
        : ['lunch'];

    const [selectedMealType, setSelectedMealType] = useState<string>('all');
    const [search, setSearch] = useState('');
    const [pendingId, setPendingId] = useState<string | null>(null);
    const [isPending, startTransition] = useTransition();
    const [viewMode, setViewMode] = useState<'table' | 'cards'>('cards');
    const [activeImgIndexes, setActiveImgIndexes] = useState<Record<string, number>>({});
    
    const [mounted, setMounted] = useState(false);
    useEffect(() => {
        setMounted(true);
    }, []);
    
    // Only include meals whose meal_type is allowed for this company
    const availableMeals = meals.filter((m: any) => allowedMealTypes.includes(m.meal_type || 'lunch'));

    // Map sort orders and selection status from selections
    const selectionSortMap = new Map<string, number>(
        selections.map((s: any) => [s.meal_id, s.sort_order || 0])
    );
    
    const [selectedMealMap, setSelectedMealMap] = useState<Record<string, boolean>>(() => {
        const map: Record<string, boolean> = {};
        // Default: lunch meals default to true if never saved; all other meal types default to false
        meals.forEach((m: any) => {
            map[m.id] = (!m.meal_type || m.meal_type === 'lunch');
        });
        // Override with explicit saved values from DB selections
        selections.forEach((s: any) => {
            map[s.meal_id] = Boolean(s.is_selected);
        });
        return map;
    });

    const MEAL_TYPE_ORDER: Record<string, number> = {
        lunch: 1,
        breakfast: 2,
        dinner: 3,
        charcuterie: 4,
    };

    const sortCompanyMeals = (list: any[]) => {
        return [...list].sort((a, b) => {
            const typeA = MEAL_TYPE_ORDER[a.meal_type || 'lunch'] || 99;
            const typeB = MEAL_TYPE_ORDER[b.meal_type || 'lunch'] || 99;
            if (typeA !== typeB) return typeA - typeB;
            const orderA = selectionSortMap.get(a.id) || 0;
            const orderB = selectionSortMap.get(b.id) || 0;
            return orderA - orderB;
        });
    };

    const [localMeals, setLocalMeals] = useState(sortCompanyMeals(availableMeals));

    // Self-Editing Modal State (when allow_company_menu_editing is enabled)
    const [editorOpen, setEditorOpen] = useState(false);
    const [editingMeal, setEditingMeal] = useState<any | null>(null);
    const [savingMeal, setSavingMeal] = useState(false);
    const [mealToDelete, setMealToDelete] = useState<{ id: string; name: string } | null>(null);
    const [mealName, setMealName] = useState('');
    const [mealType, setMealType] = useState('lunch');
    const [mealCategory, setMealCategory] = useState('sandwich');
    const [lunchPackage, setLunchPackage] = useState('box');
    const [mealDescription, setMealDescription] = useState('');
    const [boxIncludes, setBoxIncludes] = useState('');
    const [juniorBoxIncludes, setJuniorBoxIncludes] = useState('');
    const [allowSplitBox, setAllowSplitBox] = useState(false);
    const [selectedAllergens, setSelectedAllergens] = useState<string[]>([]);
    const [imagePreview, setImagePreview] = useState<string | null>(null);
    const [mainImageFile, setMainImageFile] = useState<File | null>(null);

    function closeEditor() {
        setEditorOpen(false);
        setEditingMeal(null);
        setMealName('');
        setMealType('lunch');
        setMealCategory('sandwich');
        setLunchPackage('box');
        setMealDescription('');
        setBoxIncludes('');
        setJuniorBoxIncludes('');
        setAllowSplitBox(false);
        setSelectedAllergens([]);
        setImagePreview(null);
        setMainImageFile(null);
    }

    function openCreateMeal() {
        closeEditor();
        setEditorOpen(true);
    }

    function openEditMeal(meal: any) {
        setEditingMeal(meal);
        setMealName(meal.name || '');
        setMealType(meal.meal_type || 'lunch');
        setMealCategory(meal.category || 'sandwich');
        setLunchPackage(meal.lunch_package || 'box');
        setMealDescription(meal.description || '');
        setBoxIncludes(meal.box_includes || '');
        setJuniorBoxIncludes(meal.junior_box_includes || '');
        setAllowSplitBox(Boolean(meal.allow_split_box));
        setSelectedAllergens(Array.isArray(meal.allergens) ? meal.allergens : []);
        setImagePreview(meal.image_url || null);
        setMainImageFile(null);
        setEditorOpen(true);
    }

    function handleSelfImageChange(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0];
        if (!file) return;
        if (file.size > 10 * 1024 * 1024) {
            toast.error('Image size must be less than 10MB');
            return;
        }
        setMainImageFile(file);
        const reader = new FileReader();
        reader.onloadend = () => setImagePreview(reader.result as string);
        reader.readAsDataURL(file);
    }

    async function handleSaveCustomMeal(e: React.FormEvent) {
        e.preventDefault();
        if (!mealName.trim()) {
            toast.error('Meal name is required');
            return;
        }
        setSavingMeal(true);
        try {
            const fd = new FormData();
            fd.set('name', mealName.trim());
            fd.set('meal_type', mealType);
            fd.set('category', mealType === 'lunch' ? mealCategory : mealType);
            fd.set('lunch_package', lunchPackage);
            fd.set('description', mealDescription);
            fd.set('box_includes', mealType === 'lunch' ? boxIncludes : '');
            fd.set('junior_box_includes', mealType === 'lunch' ? juniorBoxIncludes : '');
            fd.set('allow_split_box', (mealType === 'lunch' && allowSplitBox) ? 'true' : 'false');
            fd.set('allergens', JSON.stringify(selectedAllergens));
            if (mainImageFile) fd.set('image_file', mainImageFile);
            fd.set('image_url', (!mainImageFile && imagePreview?.startsWith('http')) ? imagePreview : '');

            const res = editingMeal
                ? await updateCompanySpecialtyMeal(editingMeal.id, fd)
                : await createCompanySpecialtyMeal(fd);

            if (res.success && res.data) {
                if (editingMeal) {
                    setLocalMeals(prev => prev.map(m => m.id === res.data.id ? res.data : m));
                    toast.success(`"${mealName}" updated`);
                } else {
                    setLocalMeals(prev => [...prev, res.data]);
                    setSelectedMealMap(prev => ({ ...prev, [res.data.id]: false }));
                    toast.success(`"${mealName}" submitted for approval! You will receive an email once reviewed.`);
                }
                closeEditor();
            } else {
                toast.error(res.error || 'Failed to save meal');
            }
        } finally {
            setSavingMeal(false);
        }
    }

    async function executeDeleteCustomMeal() {
        if (!mealToDelete) return;
        const res = await deleteCompanySpecialtyMeal(mealToDelete.id);
        if (res.success) {
            setLocalMeals(prev => prev.filter(m => m.id !== mealToDelete.id));
            toast.success(`"${mealToDelete.name}" deleted`);
        } else {
            toast.error(res.error || 'Failed to delete meal');
        }
        setMealToDelete(null);
    }

    const filteredMeals = localMeals.filter((meal: any) => {
        const matchesType = selectedMealType === 'all' || (meal.meal_type || 'lunch') === selectedMealType;
        const matchesSearch = meal.name.toLowerCase().includes(search.toLowerCase()) ||
            (meal.category && meal.category.toLowerCase().includes(search.toLowerCase()));
        return matchesType && matchesSearch;
    });

    const mealTypeLabels: Record<string, string> = {
        lunch: 'Lunch',
        breakfast: 'Breakfast',
        dinner: 'Dinner',
        charcuterie: 'Charcuterie',
    };

    const mealTypeColors: Record<string, string> = {
        lunch: 'bg-amber-50 text-amber-700 border-amber-200',
        breakfast: 'bg-orange-50 text-orange-700 border-orange-200',
        dinner: 'bg-indigo-50 text-indigo-700 border-indigo-200',
        charcuterie: 'bg-rose-50 text-rose-700 border-rose-200',
    };

    const handleMove = async (mealId: string, direction: 'up' | 'down') => {
        const currentIndex = localMeals.findIndex(m => m.id === mealId);
        if (currentIndex === -1) return;

        if (direction === 'up' && currentIndex === 0) return;
        if (direction === 'down' && currentIndex === localMeals.length - 1) return;

        const neighborIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
        const currentMeal = localMeals[currentIndex];
        const neighborMeal = localMeals[neighborIndex];

        // We use the neighbor's order as base
        const neighborOrder = selectionSortMap.get(neighborMeal.id) || 0;
        const newOrder = direction === 'up' ? neighborOrder - 1 : neighborOrder + 1;

        // Update local state
        const updatedMeals = [...localMeals];
        const [movedItem] = updatedMeals.splice(currentIndex, 1);
        updatedMeals.splice(neighborIndex, 0, movedItem);
        
        setLocalMeals(updatedMeals);
        selectionSortMap.set(mealId, newOrder);

        // Update DB
        const result = await updateMenuSortOrder(mealId, newOrder);
        if (!result.success) {
            toast.error('Failed to update display order');
        }
    };

    const handleToggle = async (mealId: string, currentStatus: boolean) => {
        const nextStatus = !currentStatus;
        setSelectedMealMap(prev => ({ ...prev, [mealId]: nextStatus }));
        setPendingId(mealId);
        startTransition(async () => {
            const result = await toggleMenuSelection(mealId, nextStatus);
            if (result.success) {
                toast.success(`Menu updated: ${meals.find((m: any) => m.id === mealId)?.name}`);
            } else {
                setSelectedMealMap(prev => ({ ...prev, [mealId]: currentStatus }));
                toast.error('Failed to update menu selection');
            }
            setPendingId(null);
        });
    };

    return (
        <div className="space-y-8">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-extrabold tracking-tight text-gray-900">Menu Management</h1>
                    <p className="text-gray-500 font-medium mt-1">Select the meals you want to offer to your guides and customers.</p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    {canSelfEdit && (
                        <Button onClick={openCreateMeal} className="gap-1.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-bold h-10 px-4 shadow-md shadow-violet-100">
                            <Plus className="size-4" /> Add Custom Meal
                        </Button>
                    )}
                    <Button onClick={() => window.print()} variant="outline" className="gap-1.5 rounded-xl border-gray-200 bg-white hover:bg-gray-50 text-gray-700 font-bold h-10 px-4">
                        <Printer className="size-4" /> Print Menu
                    </Button>
                    <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-xl">
                        <Button 
                            variant="ghost" 
                            size="sm" 
                            onClick={() => setViewMode('table')}
                            className={`h-8 rounded-lg px-3 transition-all ${viewMode === 'table' ? 'bg-white shadow-sm text-violet-600' : 'text-gray-500'}`}
                        >
                            <List className="size-4 mr-1.5" />
                            <span className="text-xs font-bold">Table</span>
                        </Button>
                        <Button 
                            variant="ghost" 
                            size="sm" 
                            onClick={() => setViewMode('cards')}
                            className={`h-8 rounded-lg px-3 transition-all ${viewMode === 'cards' ? 'bg-white shadow-sm text-violet-600' : 'text-gray-500'}`}
                        >
                            <LayoutGrid className="size-4 mr-1.5" />
                            <span className="text-xs font-bold">Cards</span>
                        </Button>
                    </div>
                    <div className="relative w-full md:w-72">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-gray-400" />
                        <Input 
                            placeholder="Search meals..." 
                            className="pl-10 h-11 rounded-xl border-gray-200 bg-white"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                        />
                    </div>
                </div>
            </div>

            {/* Meal Type Tabs (if company has multiple or to filter cleanly) */}
            {allowedMealTypes.length > 1 && (
                <div className="flex flex-wrap items-center gap-2 p-1.5 bg-gray-100/80 rounded-2xl w-fit">
                    <button
                        onClick={() => setSelectedMealType('all')}
                        className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                            selectedMealType === 'all'
                                ? 'bg-white text-gray-900 shadow-sm'
                                : 'text-gray-500 hover:text-gray-900'
                        }`}
                    >
                        All Meals ({localMeals.length})
                    </button>
                    {allowedMealTypes
                        .filter(type => localMeals.some(m => (m.meal_type || 'lunch') === type))
                        .map(type => {
                        const count = localMeals.filter(m => (m.meal_type || 'lunch') === type).length;
                        return (
                            <button
                                key={type}
                                onClick={() => setSelectedMealType(type)}
                                className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                                    selectedMealType === type
                                        ? 'bg-white text-violet-700 shadow-sm'
                                        : 'text-gray-500 hover:text-gray-900'
                                }`}
                            >
                                <span>{mealTypeLabels[type] || type}</span>
                                <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                                    selectedMealType === type ? 'bg-violet-100 text-violet-700' : 'bg-gray-200 text-gray-600'
                                }`}>
                                    {count}
                                </span>
                            </button>
                        );
                    })}
                </div>
            )}

            {viewMode === 'cards' ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {filteredMeals.map((meal: any) => {
                        const isSelected = selectedMealMap[meal.id] ?? (!meal.meal_type || meal.meal_type === 'lunch');
                        const isLunch = !meal.meal_type || meal.meal_type === 'lunch';

                        // 1. Filter images based on App Settings configurations
                        const availableImages = isLunch ? [
                            { label: 'Main', url: meal.image_url },
                            ...(config?.show_box_lunch_category !== false ? [{ label: 'Standard Box', url: meal.box_lunch_image_url }] : []),
                            ...(config?.show_junior_box_lunch_category ? [{ label: 'Junior Box', url: meal.junior_box_lunch_image_url }] : []),
                            ...(config?.use_sandwich_only ? [{ label: 'Sandwich Only', url: meal.sandwich_image_url }] : []),
                        ].filter(img => !!img.url) : [
                            { label: 'Main', url: meal.image_url }
                        ].filter(img => !!img.url);

                        const activeIndex = activeImgIndexes[meal.id] ?? 0;
                        const activeImg = availableImages[activeIndex]?.url || meal.image_url;

                        // 2. Determine price and label dynamically based on active slideshow slide
                        let displayPrice = meal.price;
                        let displayLabel = isLunch ? 'Standard Box' : (mealTypeLabels[meal.meal_type] || 'Item');

                        if (isLunch) {
                            const currentSlideLabel = availableImages[activeIndex]?.label || 'Main';
                            if (currentSlideLabel === 'Junior Box') {
                                displayPrice = meal.junior_price || meal.price;
                                displayLabel = 'Junior Box';
                            } else if (currentSlideLabel === 'Sandwich Only') {
                                displayPrice = meal.sandwich_price || meal.price;
                                displayLabel = 'Sandwich Only';
                            } else if (currentSlideLabel === 'Main') {
                                const showStandardPrice = config?.show_box_lunch_category !== false;
                                const showJuniorPrice = !!config?.show_junior_box_lunch_category && meal.junior_price > 0;
                                const showSandwichPrice = !!config?.use_sandwich_only && meal.sandwich_price > 0;
                                
                                if (showStandardPrice) {
                                    displayPrice = meal.price;
                                    displayLabel = 'Standard Box';
                                } else if (showJuniorPrice) {
                                    displayPrice = meal.junior_price;
                                    displayLabel = 'Junior Box';
                                } else if (showSandwichPrice) {
                                    displayPrice = meal.sandwich_price;
                                    displayLabel = 'Sandwich Only';
                                }
                            }
                        }
                        
                        return (
                            <Card key={meal.id} className={`rounded-[32px] border-none shadow-sm transition-all duration-300 group ${
                                isSelected ? 'bg-white ring-1 ring-gray-100 hover:ring-violet-500 hover:shadow-2xl hover:shadow-violet-100' : 'bg-gray-50/80 opacity-70 grayscale'
                            }`}>
                                <CardContent className="p-6">
                                    <div className="aspect-[4/3] rounded-2xl bg-gray-100 mb-5 overflow-hidden relative">
                                        {activeImg ? (
                                            <img 
                                                src={activeImg} 
                                                alt={meal.name} 
                                                className="size-full object-cover group-hover:scale-110 transition-transform duration-500" 
                                            />
                                        ) : (
                                            <div className="size-full flex items-center justify-center text-gray-200">
                                                <UtensilsCrossed className="size-12" />
                                            </div>
                                        )}

                                        {/* Image Pagination Dots */}
                                        {availableImages.length > 1 && (
                                            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-1.5 bg-black/50 backdrop-blur-md px-2.5 py-1.5 rounded-full z-10 border border-white/10">
                                                {availableImages.map((img, idx) => {
                                                    const isActive = activeIndex === idx;
                                                    return (
                                                        <button
                                                            key={img.label}
                                                            title={img.label}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setActiveImgIndexes(prev => ({ ...prev, [meal.id]: idx }));
                                                            }}
                                                            className={`size-2 rounded-full transition-all ${
                                                                isActive 
                                                                    ? 'bg-white scale-125 shadow-sm' 
                                                                    : 'bg-white/40 hover:bg-white/60'
                                                            }`}
                                                        />
                                                    );
                                                })}
                                            </div>
                                        )}

                                        {/* Slide Navigation Arrows */}
                                        {availableImages.length > 1 && (
                                            <>
                                                <button
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        const prevIdx = (activeIndex - 1 + availableImages.length) % availableImages.length;
                                                        setActiveImgIndexes(prev => ({ ...prev, [meal.id]: prevIdx }));
                                                    }}
                                                    className="absolute left-3 top-1/2 -translate-y-1/2 size-8 bg-black/40 hover:bg-black/60 text-white rounded-full flex items-center justify-center backdrop-blur-sm z-10 transition-all opacity-0 group-hover:opacity-100 hover:scale-110"
                                                >
                                                    <ChevronLeft className="size-4" />
                                                </button>
                                                <button
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        const nextIdx = (activeIndex + 1) % availableImages.length;
                                                        setActiveImgIndexes(prev => ({ ...prev, [meal.id]: nextIdx }));
                                                    }}
                                                    className="absolute right-3 top-1/2 -translate-y-1/2 size-8 bg-black/40 hover:bg-black/60 text-white rounded-full flex items-center justify-center backdrop-blur-sm z-10 transition-all opacity-0 group-hover:opacity-100 hover:scale-110"
                                                >
                                                    <ChevronRight className="size-4" />
                                                </button>
                                            </>
                                        )}

                                        <div className="absolute top-3 right-3 flex gap-2">
                                            <div className="bg-white/90 backdrop-blur-md px-3 py-1.5 rounded-2xl text-[12px] font-black text-gray-900 shadow-sm border border-white/50 flex flex-col items-center">
                                                <span>${Number(displayPrice).toFixed(2)}</span>
                                                <span className="text-[8px] text-violet-600 border-t border-gray-100 mt-0.5 pt-0.5 font-bold uppercase tracking-wider">{displayLabel}</span>
                                            </div>
                                            <Badge className={`text-[10px] font-bold rounded-full px-2.5 py-0.5 uppercase tracking-wider shadow-sm border-none ${
                                                meal.approval_status === 'pending'
                                                    ? 'bg-amber-500 text-white'
                                                    : meal.approval_status === 'rejected'
                                                        ? 'bg-rose-500 text-white'
                                                        : isSelected ? 'bg-emerald-500 text-white' : 'bg-gray-400 text-white'
                                            }`}>
                                                {meal.approval_status === 'pending'
                                                    ? 'Pending Approval'
                                                    : meal.approval_status === 'rejected'
                                                        ? 'Denied'
                                                        : isSelected ? 'Available' : 'Hidden'}
                                            </Badge>
                                        </div>
                                    </div>

                                    <div className="space-y-1 mb-4">
                                        <div className="flex items-center justify-between gap-2">
                                            <h3 className="font-bold text-[17px] text-gray-900 tracking-tight truncate">{meal.name}</h3>
                                            <div className="flex items-center gap-1 shrink-0">
                                                <Badge variant="outline" className={`text-[9px] font-bold uppercase tracking-wider rounded-md border ${mealTypeColors[meal.meal_type || 'lunch'] || 'bg-gray-50 text-gray-700'}`}>
                                                    {mealTypeLabels[meal.meal_type || 'lunch'] || meal.meal_type}
                                                </Badge>
                                                {meal.category && (
                                                    <Badge variant="outline" className="text-[9px] font-black uppercase tracking-widest rounded-lg border-gray-100 text-gray-400 px-2">
                                                        {meal.category}
                                                    </Badge>
                                                )}
                                            </div>
                                        </div>
                                        <div className="text-xs text-gray-500 font-medium line-clamp-2 leading-relaxed min-h-[32px]">
                                            {meal.description ? <FormattedText text={meal.description} /> : 'No description available for this item.'}
                                        </div>
                                        {meal.approval_status === 'rejected' && meal.rejection_reason && (
                                            <div className="mt-2 p-2 rounded-lg bg-rose-50 border border-rose-100 text-[11px] text-rose-700 font-medium">
                                                <strong>Denial note:</strong> {meal.rejection_reason}
                                            </div>
                                        )}
                                    </div>

                                    <div className="pt-4 border-t border-gray-50 flex items-center justify-between">
                                        <div className="flex items-center gap-1">
                                            <Button 
                                                variant="ghost" 
                                                size="icon" 
                                                className="size-7 text-gray-300 hover:text-violet-600 hover:bg-violet-50 rounded-lg disabled:opacity-20"
                                                onClick={() => handleMove(meal.id, 'up')}
                                                disabled={localMeals.findIndex(m => m.id === meal.id) === 0}
                                            >
                                                <ChevronLeft className="size-4" />
                                            </Button>
                                            <Button 
                                                variant="ghost" 
                                                size="icon" 
                                                className="size-7 text-gray-300 hover:text-violet-600 hover:bg-violet-50 rounded-lg disabled:opacity-20"
                                                onClick={() => handleMove(meal.id, 'down')}
                                                disabled={localMeals.findIndex(m => m.id === meal.id) === localMeals.length - 1}
                                            >
                                                <ChevronRight className="size-4" />
                                            </Button>
                                            {pendingId === meal.id && <Loader2 className="size-3 text-violet-600 animate-spin ml-1" />}
                                        </div>
                                        <div className="flex items-center gap-2">
                                            {canSelfEdit && (
                                                <>
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        onClick={() => openEditMeal(meal)}
                                                        className="size-7 text-gray-400 hover:text-violet-600 hover:bg-violet-50 rounded-lg"
                                                        title="Edit Meal"
                                                    >
                                                        <Pencil className="size-3.5" />
                                                    </Button>
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        onClick={() => setMealToDelete({ id: meal.id, name: meal.name })}
                                                        className="size-7 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                                                        title="Delete Meal"
                                                    >
                                                        <Trash2 className="size-3.5" />
                                                    </Button>
                                                </>
                                            )}
                                            <Switch 
                                                checked={isSelected} 
                                                disabled={meal.approval_status === 'pending' || meal.approval_status === 'rejected'}
                                                onCheckedChange={() => handleToggle(meal.id, isSelected)}
                                                className="data-[state=checked]:bg-violet-600 scale-90"
                                            />
                                        </div>
                                    </div>
                                </CardContent>
                            </Card>
                        );
                    })}
                </div>
            ) : (
                <Card className="rounded-3xl border-none shadow-sm overflow-hidden bg-white">
                    <Table>
                        <TableHeader className="bg-gray-50/50">
                            <TableRow className="hover:bg-transparent border-gray-100">
                                <TableHead className="w-[100px] font-bold text-gray-900 py-4 pl-6 text-center">Image</TableHead>
                                <TableHead className="font-bold text-gray-900 py-4">Name</TableHead>
                                <TableHead className="font-bold text-gray-900 py-4">Meal Type</TableHead>
                                <TableHead className="font-bold text-gray-900 py-4">Category</TableHead>
                                <TableHead className="font-bold text-gray-900 py-4">Price</TableHead>
                                <TableHead className="font-bold text-gray-900 py-4">Status</TableHead>
                                <TableHead className="font-bold text-gray-900 py-4 text-center">Order</TableHead>
                                <TableHead className="text-right font-bold text-gray-900 py-4 pr-6">Selection</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {filteredMeals.map((meal: any, idx) => {
                                const isSelected = selectedMealMap[meal.id] ?? (!meal.meal_type || meal.meal_type === 'lunch');
                                const isLunch = !meal.meal_type || meal.meal_type === 'lunch';

                                const availableImages = isLunch ? [
                                    { label: 'Main', url: meal.image_url },
                                    ...(config?.show_box_lunch_category !== false ? [{ label: 'Standard Box', url: meal.box_lunch_image_url }] : []),
                                    ...(config?.show_junior_box_lunch_category ? [{ label: 'Junior Box', url: meal.junior_box_lunch_image_url }] : []),
                                    ...(config?.use_sandwich_only ? [{ label: 'Sandwich Only', url: meal.sandwich_image_url }] : []),
                                ].filter(img => !!img.url) : [
                                    { label: 'Main', url: meal.image_url }
                                ].filter(img => !!img.url);

                                const activeIndex = activeImgIndexes[meal.id] ?? 0;
                                const activeImg = availableImages[activeIndex]?.url || meal.image_url;

                                let displayPrice = meal.price;
                                let displayLabel = isLunch ? 'Standard Box' : (mealTypeLabels[meal.meal_type] || 'Item');

                                if (isLunch) {
                                    const showStandardPrice = config?.show_box_lunch_category !== false;
                                    const showJuniorPrice = !!config?.show_junior_box_lunch_category && meal.junior_price > 0;
                                    const showSandwichPrice = !!config?.use_sandwich_only && meal.sandwich_price > 0;

                                    const currentSlideLabel = availableImages[activeIndex]?.label || 'Main';

                                    if (currentSlideLabel === 'Junior Box') {
                                        displayPrice = meal.junior_price || meal.price;
                                        displayLabel = 'Junior Box';
                                    } else if (currentSlideLabel === 'Sandwich Only') {
                                        displayPrice = meal.sandwich_price || meal.price;
                                        displayLabel = 'Sandwich Only';
                                    } else if (currentSlideLabel === 'Main') {
                                        if (showStandardPrice) {
                                            displayPrice = meal.price;
                                            displayLabel = 'Standard Box';
                                        } else if (showJuniorPrice) {
                                            displayPrice = meal.junior_price;
                                            displayLabel = 'Junior Box';
                                        } else if (showSandwichPrice) {
                                            displayPrice = meal.sandwich_price;
                                            displayLabel = 'Sandwich Only';
                                        }
                                    }
                                }

                                return (
                                    <TableRow key={meal.id} className="border-gray-50 hover:bg-violet-50/10 transition-colors">
                                        <TableCell className="pl-6">
                                            <div className="flex flex-col items-center gap-1.5">
                                                <div className="size-16 rounded-xl bg-gray-50 flex items-center justify-center overflow-hidden border border-gray-100 shadow-sm mx-auto relative">
                                                    {activeImg ? (
                                                        <img src={activeImg} alt={meal.name} className="size-full object-cover" />
                                                    ) : (
                                                        <UtensilsCrossed className="size-6 text-gray-200" />
                                                    )}
                                                </div>
                                                {availableImages.length > 1 && (
                                                    <div className="flex gap-1 bg-gray-100 p-0.5 rounded-full border border-gray-200">
                                                        {availableImages.map((img, i) => {
                                                            const isActive = activeIndex === i;
                                                            return (
                                                                <button
                                                                    key={img.label}
                                                                    title={img.label}
                                                                    onClick={() => setActiveImgIndexes(prev => ({ ...prev, [meal.id]: i }))}
                                                                    className={`size-2 rounded-full transition-all ${
                                                                        isActive ? 'bg-violet-600 scale-110 shadow-sm' : 'bg-gray-300 hover:bg-gray-400'
                                                                    }`}
                                                                />
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <p className="font-bold text-[15px] text-gray-900">{meal.name}</p>
                                            <div className="text-xs text-gray-500 font-medium line-clamp-1">
                                                {meal.description ? <FormattedText text={meal.description} /> : null}
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <Badge variant="outline" className={`text-[10px] font-bold rounded-lg px-2.5 py-0.5 uppercase tracking-wider border ${mealTypeColors[meal.meal_type || 'lunch'] || 'bg-gray-50 text-gray-700'}`}>
                                                {mealTypeLabels[meal.meal_type || 'lunch'] || meal.meal_type}
                                            </Badge>
                                        </TableCell>
                                        <TableCell>
                                            <Badge variant="outline" className="capitalize text-[10px] font-bold rounded-lg px-2.5 py-0.5 border-gray-200 text-gray-500 bg-gray-50/50">{meal.category}</Badge>
                                        </TableCell>
                                        <TableCell className="font-bold text-gray-900">
                                            <div>${Number(displayPrice).toFixed(2)}</div>
                                            <div className="text-[10px] text-violet-600 font-bold uppercase tracking-wider">{displayLabel}</div>
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex items-center gap-2">
                                                <Badge 
                                                    variant={isSelected ? 'default' : 'secondary'} 
                                                    className={`text-[10px] font-bold rounded-lg px-2.5 py-0.5 uppercase tracking-wider ${
                                                        meal.approval_status === 'pending'
                                                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                                                            : meal.approval_status === 'rejected'
                                                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                                                : isSelected ? 'bg-emerald-50 text-emerald-700 border-emerald-100 hover:bg-emerald-50' : 'bg-gray-100 text-gray-400 border-gray-200'
                                                    }`}
                                                >
                                                    {meal.approval_status === 'pending'
                                                        ? 'Pending'
                                                        : meal.approval_status === 'rejected'
                                                            ? 'Denied'
                                                            : isSelected ? 'Active' : 'Disabled'}
                                                </Badge>
                                                {pendingId === meal.id && <Loader2 className="size-3 text-violet-600 animate-spin" />}
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex items-center justify-center gap-1">
                                                <Button 
                                                    variant="ghost" 
                                                    size="icon" 
                                                    className="size-8 text-gray-400 hover:text-violet-600 hover:bg-violet-50 rounded-lg disabled:opacity-30"
                                                    onClick={() => handleMove(meal.id, 'up')}
                                                    disabled={idx === 0}
                                                >
                                                    <ArrowUp className="size-4" />
                                                </Button>
                                                <Button 
                                                    variant="ghost" 
                                                    size="icon" 
                                                    className="size-8 text-gray-400 hover:text-violet-600 hover:bg-violet-50 rounded-lg disabled:opacity-30"
                                                    onClick={() => handleMove(meal.id, 'down')}
                                                    disabled={idx === filteredMeals.length - 1}
                                                >
                                                    <ArrowDown className="size-4" />
                                                </Button>
                                            </div>
                                        </TableCell>
                                        <TableCell className="text-right pr-6">
                                            <div className="inline-flex items-center gap-2 justify-end">
                                                {canSelfEdit && (
                                                    <>
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="icon"
                                                            onClick={() => openEditMeal(meal)}
                                                            className="size-7 text-gray-400 hover:text-violet-600 hover:bg-violet-50 rounded-lg"
                                                            title="Edit Meal"
                                                        >
                                                            <Pencil className="size-3.5" />
                                                        </Button>
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="icon"
                                                            onClick={() => setMealToDelete({ id: meal.id, name: meal.name })}
                                                            className="size-7 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                                                            title="Delete Meal"
                                                        >
                                                            <Trash2 className="size-3.5" />
                                                        </Button>
                                                    </>
                                                )}
                                                <Switch 
                                                    checked={isSelected} 
                                                    disabled={meal.approval_status === 'pending' || meal.approval_status === 'rejected'}
                                                    onCheckedChange={() => handleToggle(meal.id, isSelected)}
                                                    className="data-[state=checked]:bg-violet-600 scale-90"
                                                />
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                );
                            })}
                        </TableBody>
                    </Table>
                </Card>
            )}

            {filteredMeals.length === 0 && (
                <div className="flex flex-col items-center justify-center py-20 text-center">
                    <div className="size-20 rounded-full bg-gray-50 flex items-center justify-center mb-6">
                        <Search className="size-10 text-gray-200" />
                    </div>
                    <h3 className="text-xl font-bold text-gray-900">No meals found</h3>
                    <p className="text-gray-500 mt-1 max-w-xs">Try adjusting your search to find what you&apos;re looking for.</p>
                </div>
            )}

            <div className="p-6 rounded-3xl bg-violet-50 border border-violet-100 flex items-start gap-4">
                <div className="size-10 rounded-xl bg-white flex items-center justify-center text-violet-600 shadow-sm shrink-0">
                    <Info className="size-5" />
                </div>
                <div>
                    <h4 className="font-bold text-violet-900">Pro Tip</h4>
                    <p className="text-sm text-violet-700/80 mt-1 font-medium leading-relaxed">
                        Changes here are applied instantly to your custom ordering app. Your guides will see the updated menu the next time they refresh their page.
                    </p>
                </div>
            </div>

            {(() => {
                const activeMeals = localMeals.filter(m => m.is_active && m.approval_status !== 'pending' && m.approval_status !== 'rejected' && (selectedMealMap[m.id] ?? (!m.meal_type || m.meal_type === 'lunch')));
                const mealChunks = [];
                const chunkSize = 4;
                for (let i = 0; i < activeMeals.length; i += chunkSize) {
                    mealChunks.push(activeMeals.slice(i, i + chunkSize));
                }

                return mounted && createPortal(
                    <div id="print-menu-section" className="hidden">
                        {mealChunks.map((chunk, idx) => (
                            <div 
                                key={idx} 
                                className="print-page flex flex-col justify-center" 
                                style={{ 
                                    pageBreakAfter: idx === mealChunks.length - 1 ? 'avoid' : 'always', 
                                    breakAfter: idx === mealChunks.length - 1 ? 'avoid' : 'page' 
                                }}
                            >
                                    <div className="flex flex-col items-center mb-6 shrink-0">
                                        <svg width="340" height="65" viewBox="0 0 340 65" className="mx-auto select-none pointer-events-none">
                                            <g transform="translate(10, 8)">
                                                <g transform="skewX(-8)">
                                                    <rect x="0" y="2" width="112" height="38" rx="6" fill="#1a1a1a" />
                                                </g>
                                                <text 
                                                    x="56" 
                                                    y="30" 
                                                    fill="white" 
                                                    textAnchor="middle"
                                                    style={{
                                                        fontFamily: 'var(--font-bebas), sans-serif',
                                                        fontSize: '25px',
                                                        fontWeight: 'bold',
                                                        letterSpacing: '2px'
                                                    }}
                                                >
                                                    MOUNTAIN
                                                </text>
                                                <text 
                                                    x="122" 
                                                    y="32" 
                                                    fill="#7c3aed" 
                                                    style={{
                                                        fontFamily: 'var(--font-pacifico), cursive',
                                                        fontSize: '34px'
                                                    }}
                                                >
                                                    Mama's Café
                                                </text>
                                            </g>
                                        </svg>
                                        <p className="text-xs text-gray-400 font-bold uppercase tracking-widest mt-3">Menu</p>
                                    </div>
                                
                                <div className="grid grid-cols-2 gap-6 my-auto">
                                    {chunk.map((meal: any) => {
                                        const availableImages = [
                                            { label: 'Main', url: meal.image_url },
                                            ...(config?.show_box_lunch_category !== false ? [{ label: 'Standard Box', url: meal.box_lunch_image_url }] : []),
                                            ...(config?.show_junior_box_lunch_category ? [{ label: 'Junior Box', url: meal.junior_box_lunch_image_url }] : []),
                                            ...(config?.use_sandwich_only ? [{ label: 'Sandwich Only', url: meal.sandwich_image_url }] : []),
                                        ].filter(img => !!img.url);

                                        const activeIndex = activeImgIndexes[meal.id] ?? 0;
                                        const activeImg = availableImages[activeIndex]?.url || meal.image_url;

                                        return (
                                            <div key={meal.id} className="print-card flex flex-col space-y-2 p-3 border border-gray-100 rounded-2xl bg-white shadow-sm">
                                                <div className="relative h-[200px] w-full rounded-xl overflow-hidden bg-gray-50 border border-gray-100">
                                                    {activeImg ? (
                                                        <img 
                                                            src={activeImg} 
                                                            alt={meal.name} 
                                                            className="size-full object-cover" 
                                                        />
                                                    ) : (
                                                        <div className="size-full flex items-center justify-center text-gray-400">
                                                            <UtensilsCrossed className="size-8" />
                                                        </div>
                                                    )}
                                                </div>
                                                <div>
                                                    <div className="flex items-start justify-between gap-2">
                                                        <h3 className="text-base font-bold text-gray-900 leading-tight">{meal.name}</h3>
                                                    </div>
                                                    <p className="text-xs text-gray-400 font-semibold uppercase tracking-wider mt-1">{meal.category}</p>
                                                    <div className="text-xs text-gray-600 mt-2 leading-relaxed whitespace-pre-wrap">
                                                        {meal.description ? <FormattedText text={meal.description} /> : 'No description provided.'}
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                                <div className="absolute bottom-[10px] left-1/2 -translate-x-1/2 flex justify-center shrink-0">
                                    <svg width="40" height="40" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg" className="select-none pointer-events-none">
                                        <circle cx="20" cy="20" r="18" fill="#EDE9FE" />
                                        <text 
                                            x="20" 
                                            y="24.5" 
                                            fill="#6D28D9" 
                                            textAnchor="middle"
                                            style={{
                                                fontFamily: 'system-ui, -apple-system, sans-serif',
                                                fontSize: '14px',
                                                fontWeight: 'bold'
                                            }}
                                        >
                                            {idx + 1}
                                        </text>
                                    </svg>
                                </div>
                            </div>
                        ))}
                    </div>,
                    document.body
                );
            })()}

            {/* Font preloader to ensure browser downloads fonts on page load before print is triggered */}
            <div className="opacity-0 pointer-events-none absolute size-0 overflow-hidden" aria-hidden="true">
                <span style={{ fontFamily: 'var(--font-bebas)' }}>MOUNTAIN</span>
                <span style={{ fontFamily: 'var(--font-pacifico)' }}>Mama's Café</span>
            </div>

            <style dangerouslySetInnerHTML={{__html: `
                @import url('https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Pacifico&display=swap');
                @page {
                    size: portrait;
                    margin: 0.8cm 1cm 1.2cm 1cm;
                }
                @media print {
                    html, body {
                        background-color: white !important;
                        color: black !important;
                        height: auto !important;
                        overflow: visible !important;
                    }
                    /* Completely collapse all other containers from layout */
                    body > *:not(#print-menu-section) {
                        display: none !important;
                    }
                    /* Display print container */
                    #print-menu-section {
                        display: block !important;
                        position: relative;
                        width: 100%;
                    }
                    .print-page {
                        height: 100vh !important;
                        position: relative !important;
                        box-sizing: border-box !important;
                        display: flex !important;
                        flex-direction: column !important;
                        justify-content: center !important;
                        page-break-inside: avoid !important;
                        break-inside: avoid !important;
                        page-break-after: always !important;
                        break-after: page !important;
                    }
                    /* Page break settings */
                    .print-card {
                        page-break-inside: avoid;
                        break-inside: avoid;
                    }
                }
            `}} />
            {/* Self-Editing Meal Dialog */}
            {canSelfEdit && (
                <>
                    <Dialog open={editorOpen} onOpenChange={(val) => !val && closeEditor()}>
                        <DialogContent className="sm:max-w-[580px] max-h-[90vh] overflow-y-auto">
                            <DialogHeader>
                                <DialogTitle>{editingMeal ? 'Edit Specialty Meal' : 'Add Custom Specialty Meal'}</DialogTitle>
                                <DialogDescription>
                                    Customize this item for your company&apos;s ordering page. Pricing is managed by Mountain Mama&apos;s Café.
                                </DialogDescription>
                            </DialogHeader>
                            <form onSubmit={handleSaveCustomMeal} className="space-y-4 mt-2">
                                <div className="space-y-1.5">
                                    <Label htmlFor="co_meal_name">Meal Name *</Label>
                                    <Input
                                        id="co_meal_name"
                                        required
                                        value={mealName}
                                        onChange={(e) => setMealName(e.target.value)}
                                        placeholder="e.g. Turkey & Havarti"
                                    />
                                </div>

                                <div className="grid grid-cols-2 gap-4">
                                    <div className="space-y-1.5">
                                        <Label>Meal Type</Label>
                                        <Select value={mealType} onValueChange={(v) => v && setMealType(v)}>
                                            <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                                            <SelectContent>
                                                {allowedMealTypes.map(t => (
                                                    <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </div>
                                    {mealType === 'lunch' && (
                                        <div className="space-y-1.5">
                                            <Label>Category</Label>
                                            <Select value={mealCategory} onValueChange={(v) => v && setMealCategory(v)}>
                                                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="sandwich">Sandwich</SelectItem>
                                                    <SelectItem value="salad">Salad</SelectItem>
                                                    <SelectItem value="cookie">Cookie</SelectItem>
                                                    <SelectItem value="other">Other</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </div>
                                    )}
                                </div>

                                <div className="space-y-1.5">
                                    <Label>Description</Label>
                                    <RichTextEditor
                                        value={mealDescription}
                                        onChange={setMealDescription}
                                        placeholder="Describe the ingredients..."
                                        minHeight="90px"
                                    />
                                </div>

                                {mealType === 'lunch' && (
                                    <>
                                        <div className="space-y-1.5">
                                            <Label>Lunch Package</Label>
                                            <Select value={lunchPackage} onValueChange={(v) => v && setLunchPackage(v)}>
                                                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="box">Box Lunch</SelectItem>
                                                    <SelectItem value="bag">Bag Lunch</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </div>
                                        <div className="space-y-1.5">
                                            <Label htmlFor="co_box_includes">Box / Bag Includes *</Label>
                                            <Textarea
                                                id="co_box_includes"
                                                rows={3}
                                                required
                                                value={boxIncludes}
                                                onChange={(e) => setBoxIncludes(e.target.value)}
                                                placeholder="List everything included in the lunch..."
                                            />
                                        </div>
                                        <div className="flex items-center gap-3 py-2">
                                            <Switch checked={allowSplitBox} onCheckedChange={setAllowSplitBox} id="co_split_box" />
                                            <Label htmlFor="co_split_box" className="cursor-pointer font-bold text-violet-700">
                                                Enable Junior Box
                                            </Label>
                                        </div>
                                        {allowSplitBox && (
                                            <div className="space-y-1.5">
                                                <Label htmlFor="co_junior_includes">Junior Includes</Label>
                                                <Input
                                                    id="co_junior_includes"
                                                    value={juniorBoxIncludes}
                                                    onChange={(e) => setJuniorBoxIncludes(e.target.value)}
                                                    placeholder="Smaller sandwich, chips, cookie..."
                                                />
                                            </div>
                                        )}
                                    </>
                                )}

                                <div className="space-y-1.5">
                                    <Label>Meal Image</Label>
                                    {imagePreview ? (
                                        <div className="relative aspect-video w-full rounded-lg overflow-hidden border bg-muted group">
                                            <img src={imagePreview} alt="Preview" className="size-full object-cover" />
                                            <button
                                                type="button"
                                                onClick={() => { setImagePreview(null); setMainImageFile(null); }}
                                                className="absolute top-2 right-2 size-8 rounded-full bg-black/50 text-white flex items-center justify-center"
                                            >
                                                <X className="size-4" />
                                            </button>
                                        </div>
                                    ) : (
                                        <label htmlFor="co_meal_image" className="flex flex-col items-center justify-center aspect-video w-full rounded-lg border-2 border-dashed border-gray-200 hover:border-violet-400 cursor-pointer">
                                            <Upload className="size-5 text-gray-400 mb-1" />
                                            <span className="text-xs font-medium text-gray-500">Click to upload image</span>
                                        </label>
                                    )}
                                    <input id="co_meal_image" type="file" accept="image/*" className="hidden" onChange={handleSelfImageChange} />
                                </div>

                                <div className="p-3 rounded-xl bg-stone-50 border border-stone-200">
                                    <AllergenPicker selectedAllergens={selectedAllergens} onChange={setSelectedAllergens} />
                                </div>

                                <DialogFooter className="pt-3 border-t border-gray-100">
                                    <Button type="button" variant="outline" onClick={closeEditor}>Cancel</Button>
                                    <Button type="submit" disabled={savingMeal} className="bg-violet-600 hover:bg-violet-700 text-white font-bold">
                                        {savingMeal ? 'Saving...' : editingMeal ? 'Save Changes' : 'Add Meal'}
                                    </Button>
                                </DialogFooter>
                            </form>
                        </DialogContent>
                    </Dialog>

                    <ConfirmDialog
                        isOpen={!!mealToDelete}
                        onClose={() => setMealToDelete(null)}
                        onConfirm={executeDeleteCustomMeal}
                        title="Delete Specialty Meal"
                        description={`Are you sure you want to delete "${mealToDelete?.name}" from your specialty menu?`}
                        confirmText="Delete"
                        cancelText="Cancel"
                        variant="danger"
                    />
                </>
            )}
        </div>
    );
}
