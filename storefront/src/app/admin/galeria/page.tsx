import MediaGallery from "@/components/admin/MediaGallery";

export const dynamic = "force-dynamic";

export default function GalleryPage() {
  return (
    <div className="max-w-7xl space-y-8">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-dino-red">Catálogo</p>
        <h1 className="mt-2 font-display text-3xl font-black text-white">Galeria</h1>
      </div>
      <MediaGallery />
    </div>
  );
}
