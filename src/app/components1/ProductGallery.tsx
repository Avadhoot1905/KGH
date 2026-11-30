"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { FaChevronLeft, FaChevronRight, FaSearchPlus } from "react-icons/fa";

type Photo = {
  id: string;
  url: string;
  alt: string | null;
  isPrimary: boolean;
};

type ProductGalleryProps = {
  photos: Photo[];
  productName: string;
};

export default function ProductGallery({ photos, productName }: ProductGalleryProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isZooming, setIsZooming] = useState(false);
  const [isHoveringControls, setIsHoveringControls] = useState(false);
  const [zoomPos, setZoomPos] = useState({ x: 50, y: 50 });
  const containerRef = useRef<HTMLDivElement | null>(null);

  if (!photos || photos.length === 0) {
    return (
      <div className="w-full h-[400px] md:h-[500px] bg-neutral-900 rounded-3xl flex items-center justify-center text-gray-500 border border-neutral-800">
        No Image Available
      </div>
    );
  }

  const activePhoto = photos[activeIndex] || photos[0];

  const handleNext = () => {
    setActiveIndex((prev) => (prev + 1) % photos.length);
  };

  const handlePrev = () => {
    setActiveIndex((prev) => (prev - 1 + photos.length) % photos.length);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!containerRef.current || isHoveringControls) return;
    const rect = containerRef.current.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const rawX = ((e.clientX - rect.left) / rect.width) * 100;
    const rawY = ((e.clientY - rect.top) / rect.height) * 100;
    const x = Math.max(0, Math.min(100, rawX));
    const y = Math.max(0, Math.min(100, rawY));

    setZoomPos({ x, y });
    if (!isZooming) setIsZooming(true);
  };

  const showZoom = isZooming && !isHoveringControls;
  const lensLeft = Math.max(0, Math.min(62, zoomPos.x - 19));
  const lensTop = Math.max(0, Math.min(62, zoomPos.y - 19));

  return (
    <div className="w-full space-y-4">
      {/* Relative wrapper so Amazon-style zoom panel can sit outside overflow-hidden */}
      <div className="relative w-full">
        {/* Main Image Container */}
        <div
          ref={containerRef}
          onMouseEnter={() => {
            if (typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches) {
              setIsZooming(true);
            }
          }}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setIsZooming(false)}
          className="relative w-full h-[350px] sm:h-[450px] md:h-[500px] bg-neutral-950/65 rounded-3xl overflow-hidden border border-neutral-800 flex items-center justify-center group lg:cursor-crosshair"
        >
          {/* Keep all product photos pre-rendered & decoded for instant 0ms arrow switching */}
          {photos.map((photo, idx) => {
            const isActive = idx === activeIndex;
            return (
              <div
                key={photo.id || idx}
                aria-hidden={!isActive}
                className={`absolute inset-0 ${isActive ? "opacity-100 z-10" : "opacity-0 z-0 pointer-events-none"}`}
              >
                <Image
                  src={photo.url}
                  alt={photo.alt ?? `${productName} ${idx + 1}`}
                  fill
                  priority={idx === 0}
                  loading="eager"
                  decoding="sync"
                  sizes="(max-width: 768px) 100vw, 50vw"
                  className="object-contain p-4 select-none"
                />
              </div>
            );
          })}

          {/* Translucent Hover Lens (desktop fine pointer) */}
          {showZoom && (
            <div
              aria-hidden="true"
              className="hidden lg:block absolute w-[38%] h-[38%] border border-red-500/70 bg-white/10 shadow-[0_0_0_1px_rgba(0,0,0,0.4)] pointer-events-none z-20 rounded-md"
              style={{
                left: `${lensLeft}%`,
                top: `${lensTop}%`,
              }}
            />
          )}

          {/* Subtle Hover Hint */}
          <div className="hidden lg:flex items-center gap-1.5 absolute bottom-4 left-4 bg-black/60 backdrop-blur-md text-gray-200 text-[11px] px-2.5 py-1 rounded-full border border-white/10 pointer-events-none opacity-80 group-hover:opacity-0 transition-opacity z-20">
            <FaSearchPlus className="w-3 h-3 text-red-400" />
            <span>Hover to zoom</span>
          </div>

          {/* Navigation Arrows */}
          {photos.length > 1 && (
            <>
              <button
                onClick={handlePrev}
                onMouseEnter={() => setIsHoveringControls(true)}
                onMouseLeave={() => setIsHoveringControls(false)}
                type="button"
                className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/50 text-white flex items-center justify-center hover:bg-red-600 transition opacity-90 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 focus:outline-none border border-white/10 z-30 cursor-pointer"
                aria-label="Previous image"
              >
                <FaChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={handleNext}
                onMouseEnter={() => setIsHoveringControls(true)}
                onMouseLeave={() => setIsHoveringControls(false)}
                type="button"
                className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/50 text-white flex items-center justify-center hover:bg-red-600 transition opacity-90 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 focus:outline-none border border-white/10 z-30 cursor-pointer"
                aria-label="Next image"
              >
                <FaChevronRight className="w-4 h-4" />
              </button>
            </>
          )}

          {/* Counter Badge */}
          {photos.length > 1 && (
            <div className="absolute bottom-4 right-4 bg-black/60 backdrop-blur-md text-white text-xs px-3 py-1.5 rounded-full border border-white/10 font-medium z-20">
              {activeIndex + 1} / {photos.length}
            </div>
          )}
        </div>

        {/* Amazon-style Magnified Zoom Flyout Panel (desktop lg+) */}
        {showZoom && (
          <div
            aria-hidden="true"
            className="hidden lg:block absolute left-[calc(100%+20px)] top-0 w-[min(460px,42vw)] h-[500px] bg-neutral-950 rounded-3xl border border-neutral-700 shadow-2xl overflow-hidden z-30 pointer-events-none"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={activePhoto.url}
              alt={`${productName} zoomed`}
              className="w-full h-full object-contain p-4 select-none"
              style={{
                transform: "scale(2.5)",
                transformOrigin: `${zoomPos.x}% ${zoomPos.y}%`,
              }}
            />
            <div className="absolute bottom-3 right-3 bg-black/70 text-gray-200 text-[11px] px-2.5 py-1 rounded-full border border-white/10">
              2.5× Zoom
            </div>
          </div>
        )}
      </div>

      {/* Thumbnails Scroller */}
      {photos.length > 1 && (
        <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-thin scrollbar-thumb-neutral-850">
          {photos.map((photo, index) => (
            <button
              key={photo.id || index}
              onClick={() => setActiveIndex(index)}
              type="button"
              className={`relative w-20 h-20 rounded-2xl overflow-hidden bg-neutral-900 border-2 shrink-0 transition cursor-pointer ${
                index === activeIndex
                  ? "border-red-600 scale-95 shadow-md shadow-red-600/20"
                  : "border-neutral-800 hover:border-neutral-700 hover:scale-95"
              }`}
            >
              <Image
                src={photo.url}
                alt={`${productName} thumbnail ${index + 1}`}
                fill
                sizes="80px"
                className="object-cover p-1"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
