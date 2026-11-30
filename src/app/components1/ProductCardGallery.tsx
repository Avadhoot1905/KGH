"use client";

import { useState, useCallback } from "react";
import Image from "next/image";
import { FaChevronLeft, FaChevronRight } from "react-icons/fa";

type Photo = {
  id: string;
  url: string;
  alt: string | null;
  isPrimary?: boolean;
};

type ProductCardGalleryProps = {
  photos: Photo[];
  productName: string;
  aspectRatioClassName?: string;
  height?: string;
};

export default function ProductCardGallery({
  photos,
  productName,
  height = "200px",
}: ProductCardGalleryProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [mountedAll, setMountedAll] = useState(false);

  const warmAllPhotos = useCallback(() => {
    if (!mountedAll && photos && photos.length > 1) {
      setMountedAll(true);
    }
  }, [mountedAll, photos]);

  if (!photos || photos.length === 0) {
    return (
      <div
        className="w-full bg-[#111] rounded-lg flex items-center justify-center text-gray-500 text-sm"
        style={{ height }}
      >
        No Image
      </div>
    );
  }

  const handleNext = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    warmAllPhotos();
    setActiveIndex((prev) => (prev + 1) % photos.length);
  };

  const handlePrev = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    warmAllPhotos();
    setActiveIndex((prev) => (prev - 1 + photos.length) % photos.length);
  };

  // Only render the primary image initially so Shop keeps fast lazy loading;
  // mount remaining slides as soon as the user hovers or touches the card.
  const slidesToRender = mountedAll ? photos : [photos[activeIndex] || photos[0]];

  return (
    <div
      className="relative w-full overflow-hidden rounded-lg group"
      style={{ height }}
      onMouseEnter={warmAllPhotos}
      onPointerDown={warmAllPhotos}
      onTouchStart={warmAllPhotos}
    >
      {slidesToRender.map((photo, idx) => {
        const slideIndex = mountedAll ? idx : activeIndex;
        const isActive = slideIndex === activeIndex;
        return (
          <div
            key={photo.id || slideIndex}
            aria-hidden={!isActive}
            className={`absolute inset-0 ${isActive ? "opacity-100 z-[1]" : "opacity-0 z-0 pointer-events-none"}`}
          >
            <Image
              src={photo.url}
              alt={photo.alt ?? productName}
              fill
              loading={mountedAll ? "eager" : "lazy"}
              decoding="async"
              quality={80}
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 33vw, 280px"
              className="object-contain p-2 transition-transform duration-300 hover:scale-105"
            />
          </div>
        );
      })}

      {/* Navigation Arrows */}
      {photos.length > 1 && (
        <>
          <button
            onClick={handlePrev}
            type="button"
            className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-red-600 transition opacity-90 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 focus:outline-none border border-white/10 z-10 cursor-pointer"
            aria-label="Previous photo"
          >
            <FaChevronLeft className="w-2.5 h-2.5" />
          </button>
          <button
            onClick={handleNext}
            type="button"
            className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-red-600 transition opacity-90 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 focus:outline-none border border-white/10 z-10 cursor-pointer"
            aria-label="Next photo"
          >
            <FaChevronRight className="w-2.5 h-2.5" />
          </button>
        </>
      )}

      {/* Dots Indicator */}
      {photos.length > 1 && (
        <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex gap-1 z-10">
          {photos.map((_, idx) => (
            <span
              key={idx}
              className={`w-1.5 h-1.5 rounded-full transition-all ${
                idx === activeIndex ? "bg-red-600 scale-125 w-2.5" : "bg-white/40"
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
