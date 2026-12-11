import { Routes, Route, Link, Navigate } from "react-router-dom";
import Header from "./components/Header";
import Footer from "./components/Footer";
import Home from "./pages/Home";
import Catalog from "./pages/Catalog";
import Search from "./pages/Search";
import AnimeDetails from "./pages/AnimeDetails";
import About from "./pages/About";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Profile from "./pages/Profile";
import ProfileEdit from "./pages/ProfileEdit";
import MyComments from "./pages/MyComments";
import Bookmarks from "./pages/Bookmarks";
import Confirm from "./pages/Confirm";
import Manga from "./pages/Manga";
import Articles from "./pages/Articles";
import ArticleView from "./pages/ArticleView";
import ArticleEdit from "./pages/ArticleEdit";
import MyArticles from "./pages/MyArticles";
import MangaDetails from "./pages/MangaDetails";
import MangaReader from "./pages/MangaReader";
import UserProfile from "./pages/UserProfile";
import History from "./pages/History";
import Privacy from "./pages/Privacy";
import AuthModal from "./components/AuthModal";

export default function App() {
  return (
    <>
      <Header />
      <main className="panel">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/anime" element={<Catalog />} />
          <Route path="/search" element={<Search />} />
          <Route path="/anime/:id" element={<AnimeDetails />} />
          <Route path="/about" element={<About />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/confirm" element={<Confirm />} />
          <Route path="/manga" element={<Manga />} />
          <Route path="/manga/:id" element={<MangaDetails />} />
          <Route path="/manga/:id/chapter/:chapterId" element={<MangaReader />} />
          <Route path="/articles" element={<Articles />} />
          <Route path="/articles/new" element={<ArticleEdit />} />
          <Route path="/articles/mine" element={<MyArticles />} />
          <Route path="/articles/:id" element={<ArticleView />} />
          <Route path="/articles/:id/edit" element={<ArticleEdit />} />
          <Route path="/news" element={<Navigate to="/articles" replace />} />
          <Route path="/user/:id" element={<UserProfile />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/profile/edit" element={<ProfileEdit />} />
          <Route path="/comments" element={<MyComments />} />
          <Route path="/history" element={<History />} />
          <Route path="/bookmarks" element={<Bookmarks />} />
          <Route path="*" element={<div className="state">Сторінку не знайдено. <Link to="/" className="link">На головну</Link></div>} />
        </Routes>
      </main>
      <Footer />
      <AuthModal />
    </>
  );
}
