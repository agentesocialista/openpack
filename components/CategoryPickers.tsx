"use client";

import { ArrowRight, ChevronDown, LoaderCircle, X } from "lucide-react";
import Image from "next/image";
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { useTapToOpen } from "@/hooks/use-tap-to-open";
import { getAssetUrl } from "@/lib/assets";
import { fitPickerName } from "@/lib/fit-name";
import {
    INVALID_GITHUB_REPO_MESSAGE,
    fetchGitHubRepoOption,
    getGitHubRepoErrorMessage,
    parseGitHubRepoInput,
} from "@/lib/github";
import {
    MAX_PRIVATE_ALTERNATIVES,
    getPrivateAlternativeLabel,
    type AppOption,
    type PackItem,
} from "@/lib/pack";

const triggerClassName =
    "flex h-full cursor-pointer touch-pan-y flex-col items-center rounded-2xl bg-[#2B2B2B] p-4 text-[#aeaeae] transition outline-none hover:bg-[#ededed] focus-visible:outline-hidden hover:text-black focus:bg-[#ededed] focus:text-black data-[state=open]:bg-[#ededed] data-[state=open]:text-black md:rounded-3xl";
const triggerNameClassName =
    "mt-5 max-w-18 text-center text-xs leading-tight font-medium break-words lg:max-w-24 lg:text-base picker-xl:max-w-28 picker-2xl:max-w-40";
// The width and font size of triggerNameClassName at each breakpoint, in px
// at the default font size.
const triggerNameSlots = [
    { width: 72, fontSize: 12 },
    { width: 96, fontSize: 16 },
    { width: 112, fontSize: 16 },
    { width: 160, fontSize: 16 },
];

/** A picker's visible name, which wraps only between words or at a hint. */
function TriggerName({ name }: { name: string }) {
    const { parts, fontSizes } = fitPickerName(name, triggerNameSlots);
    // In rem, like the slots, so the name follows the browser's font size.
    const [size, sizeLg, sizeXl, size2xl] = fontSizes.map(
        (fontSize) => `${fontSize / 16}rem`,
    );

    return (
        <div data-picker-name className={triggerNameClassName}>
            {/* A smaller size is set on this inline span, so the lines keep
                their height and the picker keeps its size. */}
            <span
                className="picker-xl:text-(length:--name-size-xl) picker-2xl:text-(length:--name-size-2xl) text-(length:--name-size) lg:text-(length:--name-size-lg)"
                style={
                    {
                        "--name-size": size,
                        "--name-size-lg": sizeLg,
                        "--name-size-xl": sizeXl,
                        "--name-size-2xl": size2xl,
                    } as React.CSSProperties
                }
            >
                {parts.map((part, index) => (
                    <React.Fragment key={index}>
                        {index > 0 && <wbr />}
                        {part}
                    </React.Fragment>
                ))}
            </span>
        </div>
    );
}

const logoSrc = (app: AppOption) =>
    app.logo ?? getAssetUrl(`/app-logos/${app.id}.jpg`);

type CategoryPickersProps = {
    item: PackItem;
    /** The category's options, already sorted for display. */
    mainstreamApps: AppOption[];
    openKey: string | null;
    onOpenChange: (key: string, open: boolean) => void;
    onCloseAutoFocus: (event: Event, key: string) => void;
    getTriggerHandlers: ReturnType<typeof useTapToOpen>;
    onSelectMainstreamApp: (category: string, app: AppOption) => void;
    onAddPrivateAlternative: (category: string, app: AppOption) => void;
    onTogglePrivateAlternative: (category: string, app: AppOption) => void;
    onClearPrivateAlternatives: (category: string) => void;
    /** Keeps menus clear of the sticky mobile export bar. */
    menuCollisionPadding: { bottom: number };
};

export default function CategoryPickers({
    item,
    mainstreamApps,
    openKey,
    onOpenChange,
    onCloseAutoFocus,
    getTriggerHandlers,
    onSelectMainstreamApp,
    onAddPrivateAlternative,
    onTogglePrivateAlternative,
    onClearPrivateAlternatives,
    menuCollisionPadding,
}: CategoryPickersProps) {
    const mainTriggerRef = useRef<HTMLButtonElement>(null);
    const altTriggerRef = useRef<HTMLButtonElement>(null);
    const altContainerRef = useRef<HTMLDivElement>(null);
    const popoverRef = useRef<HTMLDivElement>(null);
    const repoInputRef = useRef<HTMLInputElement>(null);
    const abortRef = useRef<AbortController | null>(null);
    const [repoInput, setRepoInput] = useState("");
    const [repoError, setRepoError] = useState<string | null>(null);
    const [isLoadingRepo, setIsLoadingRepo] = useState(false);
    const inputId = useId();
    const errorId = `${inputId}-error`;
    const dialogId = `${inputId}-dialog`;

    // A menu still animating closed treats a tap on its own trigger as an
    // outside tap and would close the menu that tap just reopened. The
    // trigger toggles its menu itself, so ignore those.
    const ignoreOwnTrigger = (
        event: Event,
        trigger: React.RefObject<HTMLButtonElement | null>,
    ) => {
        if (trigger.current?.contains(event.target as Node)) {
            event.preventDefault();
        }
    };
    const selected = item.private_alternatives;
    const mainKey = `${item.category}-main`;
    const altKey = `${item.category}-alt`;
    const isAltOpen = openKey === altKey;
    const atAlternativeCap = selected.length >= MAX_PRIVATE_ALTERNATIVES;
    // Includes the visible "[Pick]" label, so speech users can say "Pick".
    const selectedNames =
        selected.length > 0
            ? selected.map((alternative) => alternative.name).join(", ")
            : "Pick";

    useEffect(() => {
        if (!isAltOpen) {
            abortRef.current?.abort();
            return;
        }
        repoInputRef.current?.focus();
        const handlePointerDown = (event: PointerEvent) => {
            if (altContainerRef.current?.contains(event.target as Node)) return;
            onOpenChange(altKey, false);
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            onOpenChange(altKey, false);
            altTriggerRef.current?.focus();
        };
        document.addEventListener("pointerdown", handlePointerDown, true);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("pointerdown", handlePointerDown, true);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [isAltOpen, altKey, onOpenChange]);

    // On narrow screens the picker sits near the right edge, so anchor the
    // popover to the viewport instead of its trigger.
    useLayoutEffect(() => {
        if (!isAltOpen) return;
        const positionPopover = () => {
            const trigger = altTriggerRef.current;
            const popover = popoverRef.current;
            if (!trigger || !popover) return;
            if (window.innerWidth >= 640) {
                popover.style.left = "";
                popover.style.right = "";
                popover.style.width = "";
                popover.style.transform = "";
                return;
            }
            const viewportWidth =
                document.documentElement.clientWidth || window.innerWidth;
            const margin = 16;
            const width = Math.min(352, viewportWidth - margin * 2);
            const rect = trigger.getBoundingClientRect();
            const left = Math.min(
                Math.max(
                    margin,
                    rect.left + rect.width / 2 - width / 2,
                ),
                viewportWidth - width - margin,
            );
            popover.style.left = `${left - rect.left}px`;
            popover.style.right = "auto";
            popover.style.width = `${width}px`;
            popover.style.transform = "none";
        };
        positionPopover();
        window.addEventListener("resize", positionPopover);
        return () => window.removeEventListener("resize", positionPopover);
    }, [isAltOpen]);

    useEffect(() => () => abortRef.current?.abort(), []);

    const handleAltTriggerClick = () => {
        if (isAltOpen) {
            onOpenChange(altKey, false);
            return;
        }
        // Any request from an earlier opening is aborted by the effect above.
        setRepoError(null);
        setIsLoadingRepo(false);
        onOpenChange(altKey, true);
    };

    const handleAddRepository = async (
        event: React.FormEvent<HTMLFormElement>,
    ) => {
        event.preventDefault();
        if (isLoadingRepo) return;
        if (atAlternativeCap) {
            setRepoError(
                `You can pick up to ${MAX_PRIVATE_ALTERNATIVES} repositories per category.`,
            );
            return;
        }
        const parsed = parseGitHubRepoInput(repoInput);
        if (!parsed) {
            setRepoError(INVALID_GITHUB_REPO_MESSAGE);
            return;
        }

        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setIsLoadingRepo(true);
        setRepoError(null);

        try {
            const option = await fetchGitHubRepoOption(
                parsed.owner,
                parsed.repo,
                controller.signal,
            );
            if (controller.signal.aborted) return;
            if (selected.some(({ id }) => id === option.id)) {
                setRepoError(
                    "That repository is already picked for this category.",
                );
                return;
            }
            onAddPrivateAlternative(item.category, option);
            setRepoInput("");
            window.requestAnimationFrame(() => repoInputRef.current?.focus());
        } catch (error) {
            if (controller.signal.aborted) return;
            setRepoError(getGitHubRepoErrorMessage(error));
        } finally {
            if (abortRef.current === controller) {
                abortRef.current = null;
                setIsLoadingRepo(false);
            }
        }
    };

    return (
        <div data-category={item.category} className="flex flex-col gap-2">
            <h2 className="mb-1 text-[#aeaeae]">{item.category}</h2>
            {/* Stacked, with the arrow pointing down, where a larger
                default font leaves no room for the pickers side by side. */}
            <div className="xs:p-8 picker-row:flex-row flex h-full w-full flex-col items-center justify-between gap-y-2 rounded-3xl bg-[#fff]/2 p-3 sm:w-auto sm:justify-normal sm:gap-3 md:rounded-4xl">
                <DropdownMenu
                    modal={false}
                    open={openKey === mainKey}
                    onOpenChange={(open) => onOpenChange(mainKey, open)}
                >
                    <DropdownMenuTrigger asChild>
                        <button
                            ref={mainTriggerRef}
                            type="button"
                            aria-label={`${item.category} mainstream app: ${item.mainstream_app_name}`}
                            {...getTriggerHandlers(mainKey)}
                            className={triggerClassName}
                        >
                            <div className="picker-xl:h-28 picker-xl:w-28 picker-2xl:h-40 picker-2xl:w-40 h-18 w-18 lg:h-24 lg:w-24">
                                <Image
                                    src={logoSrc({
                                        id: item.mainstream_app_id,
                                        name: item.mainstream_app_name,
                                    })}
                                    alt=""
                                    width={0}
                                    height={0}
                                    sizes="100vw"
                                    priority={item.order === 1}
                                    className="h-full w-full rounded-xl object-cover md:rounded-2xl"
                                />
                            </div>
                            <TriggerName name={item.mainstream_app_name} />
                            <ChevronDown className="mt-1 h-4 w-4" />
                        </button>
                    </DropdownMenuTrigger>

                    <DropdownMenuContent
                        onCloseAutoFocus={(event) =>
                            onCloseAutoFocus(event, mainKey)
                        }
                        onPointerDownOutside={(event) =>
                            ignoreOwnTrigger(event, mainTriggerRef)
                        }
                        align="start"
                        side="bottom"
                        collisionPadding={menuCollisionPadding}
                        className="rounded-2xl"
                    >
                        <DropdownMenuRadioGroup
                            value={item.mainstream_app_id}
                            onValueChange={(id) => {
                                const app = mainstreamApps.find(
                                    (option) => option.id === id,
                                );
                                if (app) {
                                    onSelectMainstreamApp(item.category, app);
                                }
                            }}
                        >
                            {mainstreamApps.map((app) => (
                                <DropdownMenuRadioItem
                                    key={app.id}
                                    value={app.id}
                                    className="cursor-pointer rounded-lg py-2.5"
                                >
                                    <div className="h-5 w-5 shrink-0">
                                        <Image
                                            src={logoSrc(app)}
                                            alt=""
                                            width={0}
                                            height={0}
                                            sizes="100vw"
                                            className="h-auto w-full rounded-sm"
                                        />
                                    </div>
                                    <span className="min-w-0 text-xs break-words sm:text-sm">
                                        {app.name}
                                    </span>
                                </DropdownMenuRadioItem>
                            ))}
                        </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                </DropdownMenu>

                <ArrowRight
                    data-picker-arrow
                    className="picker-row:rotate-0 shrink-0 rotate-90 text-[#aeaeae] transition"
                    aria-hidden="true"
                />

                <div ref={altContainerRef} className="relative">
                    <button
                        ref={altTriggerRef}
                        type="button"
                        aria-label={`${item.category} repositories: ${selectedNames}; ${selected.length} of ${MAX_PRIVATE_ALTERNATIVES} selected`}
                        aria-haspopup="dialog"
                        aria-expanded={isAltOpen}
                        aria-controls={isAltOpen ? dialogId : undefined}
                        data-state={isAltOpen ? "open" : "closed"}
                        onClick={handleAltTriggerClick}
                        className={triggerClassName}
                    >
                        <div
                            className={`picker-xl:h-28 picker-xl:w-28 picker-2xl:h-40 picker-2xl:w-40 h-18 w-18 rounded-xl md:rounded-2xl lg:h-24 lg:w-24 ${
                                selected.length === 0 ? "bg-[#383838]" : ""
                            } ${
                                selected.length > 1
                                    ? "grid grid-cols-2 place-items-center gap-1 p-1"
                                    : ""
                            } relative overflow-hidden`}
                        >
                            {selected.map((alternative) => (
                                <div
                                    key={alternative.id}
                                    className={`overflow-hidden rounded-xl md:rounded-2xl ${
                                        selected.length > 1
                                            ? "aspect-square w-full bg-white/5"
                                            : "h-full w-full"
                                    }`}
                                >
                                    <Image
                                        src={logoSrc(alternative)}
                                        alt=""
                                        width={0}
                                        height={0}
                                        sizes={
                                            selected.length > 1
                                                ? "56px"
                                                : "160px"
                                        }
                                        className={`h-full w-full ${
                                            selected.length > 1
                                                ? "object-contain"
                                                : "object-cover"
                                        }`}
                                    />
                                </div>
                            ))}
                            <span className="absolute top-1 right-1 rounded-full bg-black/70 px-1.5 py-0.5 text-[10px] leading-none font-semibold text-white">
                                {selected.length}/{MAX_PRIVATE_ALTERNATIVES}
                            </span>
                        </div>
                        <TriggerName
                            name={getPrivateAlternativeLabel(selected)}
                        />
                        <ChevronDown className="mt-1 h-4 w-4" />
                    </button>

                    {isAltOpen ? (
                        <div
                            ref={popoverRef}
                            id={dialogId}
                            role="dialog"
                            aria-label={`${item.category} repositories`}
                            className="bg-popover text-popover-foreground absolute top-full right-0 z-50 mt-2 w-[min(22rem,calc(100vw-2rem))] rounded-2xl border p-3 shadow-md"
                        >
                            <div className="flex items-center justify-between gap-4 px-1 text-xs text-[#6b6b6b]">
                                <span className="min-w-0 break-words">
                                    GitHub repositories
                                </span>
                                <span className="shrink-0">
                                    {selected.length}/
                                    {MAX_PRIVATE_ALTERNATIVES}
                                </span>
                            </div>
                            <div className="bg-border -mx-1 my-2 h-px" />

                            {selected.length > 0 ? (
                                <ul className="mb-2 flex max-h-44 flex-col gap-0.5 overflow-y-auto">
                                    {selected.map((alternative) => (
                                        <li
                                            key={alternative.id}
                                            className="hover:bg-accent flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm"
                                        >
                                            <div className="h-5 w-5 shrink-0">
                                                <Image
                                                    src={logoSrc(alternative)}
                                                    alt=""
                                                    width={0}
                                                    height={0}
                                                    sizes="20px"
                                                    className="h-auto w-full rounded-sm"
                                                />
                                            </div>
                                            <a
                                                href={alternative.url}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                title={alternative.name}
                                                className="min-w-0 flex-1 truncate text-xs hover:underline sm:text-sm"
                                            >
                                                {alternative.name}
                                            </a>
                                            <button
                                                type="button"
                                                aria-label={`Remove ${alternative.name}`}
                                                onClick={() =>
                                                    onTogglePrivateAlternative(
                                                        item.category,
                                                        alternative,
                                                    )
                                                }
                                                className="shrink-0 cursor-pointer rounded p-1 text-red-700 hover:bg-black/5"
                                            >
                                                <X
                                                    className="h-4 w-4"
                                                    aria-hidden="true"
                                                />
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <p className="mb-2 px-2 py-1.5 text-xs text-[#6b6b6b]">
                                    No repositories picked yet.
                                </p>
                            )}

                            {selected.length > 0 ? (
                                <button
                                    type="button"
                                    aria-label={`Remove all ${item.category} repositories`}
                                    onClick={() =>
                                        onClearPrivateAlternatives(
                                            item.category,
                                        )
                                    }
                                    className="hover:bg-accent mb-2 flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-red-700 sm:text-sm"
                                >
                                    <X
                                        className="h-4 w-4 shrink-0"
                                        aria-hidden="true"
                                    />
                                    Remove all
                                </button>
                            ) : null}

                            <form
                                onSubmit={handleAddRepository}
                                className="flex flex-col gap-2"
                            >
                                <label
                                    htmlFor={inputId}
                                    className="px-1 text-xs font-medium"
                                >
                                    Add a GitHub repository
                                </label>
                                <div className="flex gap-2">
                                    <input
                                        ref={repoInputRef}
                                        id={inputId}
                                        type="text"
                                        inputMode="url"
                                        autoComplete="off"
                                        spellCheck={false}
                                        value={repoInput}
                                        onChange={(event) => {
                                            setRepoInput(event.target.value);
                                            if (repoError) setRepoError(null);
                                        }}
                                        placeholder="github.com/owner/repo"
                                        disabled={isLoadingRepo}
                                        aria-invalid={
                                            repoError ? true : undefined
                                        }
                                        aria-describedby={
                                            repoError ? errorId : undefined
                                        }
                                        className="focus-visible:ring-neutral-500 h-9 min-w-0 flex-1 rounded-lg border border-neutral-300 bg-white px-2.5 text-xs text-black outline-none placeholder:text-neutral-400 focus-visible:ring-2 sm:text-sm"
                                    />
                                    <button
                                        type="submit"
                                        disabled={
                                            isLoadingRepo || atAlternativeCap
                                        }
                                        className="flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-black px-3 text-xs font-medium text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
                                    >
                                        {isLoadingRepo ? (
                                            <LoaderCircle
                                                className="h-4 w-4 animate-spin"
                                                aria-hidden="true"
                                            />
                                        ) : null}
                                        {isLoadingRepo ? "Adding" : "Add"}
                                    </button>
                                </div>
                                {repoError ? (
                                    <p
                                        id={errorId}
                                        role="alert"
                                        className="px-1 text-xs leading-snug text-red-700"
                                    >
                                        {repoError}
                                    </p>
                                ) : (
                                    <p className="px-1 text-[11px] leading-snug text-[#6b6b6b]">
                                        {atAlternativeCap
                                            ? `You can pick up to ${MAX_PRIVATE_ALTERNATIVES} repositories per category.`
                                            : "Paste a repo URL or owner/repo. Its GitHub name and owner avatar are used on your pack."}
                                    </p>
                                )}
                            </form>
                        </div>
                    ) : null}
                </div>
            </div>
        </div>
    );
}
