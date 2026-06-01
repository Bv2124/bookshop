from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    AnnotationViewSet,
    AuthorViewSet,
    BookmarkViewSet,
    BookViewSet,
    LibraryView,
    LoginView,
    ReviewViewSet,
    logout,
    me,
    register,
)

router = DefaultRouter()
router.register(r"authors", AuthorViewSet, basename="author")
router.register(r"books", BookViewSet, basename="book")
router.register(r"bookmarks", BookmarkViewSet, basename="bookmark")
router.register(r"annotations", AnnotationViewSet, basename="annotation")
router.register(r"reviews", ReviewViewSet, basename="review")

urlpatterns = [
    # Auth
    path("auth/register/", register, name="register"),
    path("auth/login/", LoginView.as_view(), name="login"),
    path("auth/me/", me, name="me"),
    path("auth/logout/", logout, name="logout"),
    # Library
    path("library/", LibraryView.as_view(), name="library"),
    # Catalogue + reading aids (router):
    #   /books/, /books/{id}/, and custom actions:
    #     /books/{id}/purchase/  /books/{id}/progress/
    #     /books/{id}/file/      /books/{id}/audio/
    path("", include(router.urls)),
]
