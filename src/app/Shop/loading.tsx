import Navbar from "../components1/Navbar";
import Footer from "../components1/Footer";

export default function ShopLoading() {
  return (
    <div className="bg-[#0d0d0d] min-h-screen text-white">
      <Navbar />
      <div className="max-w-7xl mx-auto p-4 md:p-8">
        <div className="h-7 w-56 bg-[#1a1a1a] rounded animate-pulse mb-6 mx-auto" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="bg-[#1a1a1a] rounded-xl p-4 h-72 animate-pulse border border-white/5"
            />
          ))}
        </div>
      </div>
      <Footer />
    </div>
  );
}
