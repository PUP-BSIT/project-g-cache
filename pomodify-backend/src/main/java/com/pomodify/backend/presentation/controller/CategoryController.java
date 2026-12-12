package com.pomodify.backend.presentation.controller;

import com.pomodify.backend.application.command.category.*;
import com.pomodify.backend.application.helper.UserHelper;
import com.pomodify.backend.application.result.CategoryResult;
import com.pomodify.backend.application.service.CategoryService;
import com.pomodify.backend.presentation.dto.request.category.CategoryRequest;
import com.pomodify.backend.presentation.dto.request.category.UpdateCategoryRequest;
import com.pomodify.backend.presentation.dto.item.CategoryItem;
import com.pomodify.backend.presentation.dto.response.CategoryResponse;
import com.pomodify.backend.presentation.mapper.CategoryMapper;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.AuthenticationCredentialsNotFoundException;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/categories")
@Tag(name = "Categories", description = "Manage activity categories")
@Slf4j
public class CategoryController {

    private final CategoryService categoryService;
    private final UserHelper userHelper;

    public CategoryController(CategoryService categoryService, UserHelper userHelper) {
        this.categoryService = categoryService;
        this.userHelper = userHelper;
    }

    private Long requireUserId(Jwt jwt) {
        Long userId = userHelper.extractUserId(jwt);
        if (userId == null) {
            throw new AuthenticationCredentialsNotFoundException("Unauthorized: invalid user claim");
        }
        return userId;
    }

        @PostMapping
        @Operation(summary = "Create a new category")
    public ResponseEntity<CategoryResponse> createCategory(@RequestBody @Valid CategoryRequest request,
                                                           @AuthenticationPrincipal Jwt jwt) {
        Long userId = requireUserId(jwt);
        log.info("Create category request: {}", request.categoryName());

        CategoryResult result = categoryService.createCategory(
                CreateCategoryCommand.builder()
                        .user(userId)
                        .createCategory(request.categoryName())
                        .build()
        );

        CategoryItem item = CategoryMapper.toCategoryItem(result);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(CategoryMapper.toCategoryResponse(item, "Category created successfully"));
    }

        @PutMapping("/{id}")
        @Operation(summary = "Update a category")
    public ResponseEntity<CategoryResponse> updateCategory(@PathVariable Long id,
                                                           @RequestBody @Valid UpdateCategoryRequest request,
                                                           @AuthenticationPrincipal Jwt jwt) {
        Long userId = requireUserId(jwt);

        CategoryResult result = categoryService.updateCategory(
                UpdateCategoryCommand.builder()
                        .categoryId(id)
                        .changeCategoryName(request.newCategoryName())
                        .user(userId)
                        .build()
        );

        CategoryItem item = CategoryMapper.toCategoryItem(result);
        return ResponseEntity.ok(CategoryMapper.toCategoryResponse(item, "Category updated successfully"));
    }

        @DeleteMapping("/{id}")
        @Operation(summary = "Delete a category")
    public ResponseEntity<CategoryResponse> deleteCategory(@PathVariable Long id,
                                                           @AuthenticationPrincipal Jwt jwt) {
        Long userId = requireUserId(jwt);

        CategoryResult result = categoryService.deleteCategory(
                DeleteCategoryCommand.builder()
                        .categoryId(id)
                        .user(userId)
                        .build()
        );

        CategoryItem item = CategoryMapper.toCategoryItem(result);
        return ResponseEntity.ok(CategoryMapper.toCategoryResponse(item, "Category deleted successfully"));
    }

        @GetMapping
        @Operation(summary = "List all categories for current user")
    public ResponseEntity<CategoryResponse> getAllCategories(@AuthenticationPrincipal Jwt jwt) {
        Long userId = requireUserId(jwt);

        List<CategoryResult> results = categoryService.getAllCategories(
                GetAllCategoryCommand.builder()
                        .user(userId)
                        .build()
        );

        List<CategoryItem> items = results.stream()
                .map(CategoryMapper::toCategoryItem)
                .toList();

        String message = items.isEmpty()
                ? "No categories found"
                : "Categories retrieved successfully: " + items.size();

        return ResponseEntity.ok(CategoryMapper.toCategoryResponse(items, message));
    }
}
